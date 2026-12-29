import * as fs from 'fs';
import * as path from 'path';
import type { Definition, Image, Literal, Root, Yaml } from 'mdast';
import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx-jsx';
import { visit } from 'unist-util-visit';
import { createFileMapping } from '../formats/files/fileMapping.js';
import { STATIC_ASSET_FILE_TYPES } from '../formats/files/supportedFiles.js';
import { parseMdxForRoundTrip } from './mdxAnchorSyntax.js';
import { batchProcess, FILE_IO_CONCURRENCY } from './batchProcess.js';
import {
  createAssetLocalizer,
  isUrlExcluded,
  localizeFrontmatterAssetUrls,
  localizeUrlsInExpressionSource,
  PAGE_EXTENSIONS,
  type AssetLocalizer,
  type StaticUrlSettings,
} from './localizeStaticUrls.js';
import type { RelocalizedStaticAsset } from './persistPostprocessHashes.js';

type NodeWithPosition = {
  position?: {
    start: { offset?: number };
    end: { offset?: number };
  };
};

type SourceReplacement = {
  start: number;
  end: number;
  text: string;
};

function addReplacement(
  source: string,
  replacements: SourceReplacement[],
  node: NodeWithPosition,
  original: string,
  text: string,
  searchAfter?: string
): void {
  const nodeStart = node.position?.start.offset;
  const nodeEnd = node.position?.end.offset;
  if (
    nodeStart === undefined ||
    nodeEnd === undefined ||
    !original ||
    original === text
  ) {
    return;
  }

  const raw = source.slice(nodeStart, nodeEnd);
  const markerIndex = searchAfter ? raw.indexOf(searchAfter) : 0;
  if (markerIndex < 0) return;
  const originalIndex = raw.indexOf(
    original,
    markerIndex + (searchAfter?.length ?? 0)
  );
  if (originalIndex < 0) return;

  const start = nodeStart + originalIndex;
  replacements.push({ start, end: start + original.length, text });
}

function transformMdxAssetUrls(
  mdxContent: string,
  filePath: string,
  defaultLocale: string,
  options: StaticUrlSettings['options'],
  localizeAsset: AssetLocalizer
): { content: string; hasChanges: boolean } {
  let ast: Root;
  try {
    ast = parseMdxForRoundTrip(
      mdxContent,
      options?.headingIds?.format,
      filePath
    );
  } catch {
    return { content: mdxContent, hasChanges: false };
  }

  const replacements: SourceReplacement[] = [];
  const exclude = options?.excludeStaticUrls ?? [];
  const transformAsset = (url: string): string | null => {
    const localized = localizeAsset(url);
    if (!localized || isUrlExcluded(url, exclude, defaultLocale)) return null;
    return localized;
  };

  visit(ast, ['image', 'definition'], (node) => {
    const assetNode = node as Image | Definition;
    if (!assetNode.url) return;
    const localized = transformAsset(assetNode.url);
    if (!localized) return;
    addReplacement(
      mdxContent,
      replacements,
      assetNode,
      assetNode.url,
      localized,
      assetNode.type === 'definition' ? ']:' : ']('
    );
  });

  visit(ast, 'yaml', (node) => {
    const yamlNode = node as Yaml;
    const localized = localizeFrontmatterAssetUrls(
      yamlNode.value,
      transformAsset
    );
    addReplacement(
      mdxContent,
      replacements,
      yamlNode,
      yamlNode.value,
      localized
    );
  });

  visit(ast, ['mdxJsxFlowElement', 'mdxJsxTextElement'], (node) => {
    const jsxNode = node as MdxJsxFlowElement | MdxJsxTextElement;
    for (const attr of jsxNode.attributes ?? []) {
      if (attr.type !== 'mdxJsxAttribute' || !attr.value) continue;
      if (typeof attr.value === 'string') {
        const localized = transformAsset(attr.value);
        if (!localized) continue;
        addReplacement(
          mdxContent,
          replacements,
          jsxNode,
          attr.value,
          localized,
          String(attr.name)
        );
        continue;
      }
      if (
        attr.value.type === 'mdxJsxAttributeValueExpression' &&
        typeof attr.value.value === 'string'
      ) {
        const localized = localizeUrlsInExpressionSource(
          attr.value.value,
          transformAsset,
          []
        );
        addReplacement(
          mdxContent,
          replacements,
          jsxNode,
          attr.value.value,
          localized,
          String(attr.name)
        );
      }
    }
  });

  visit(ast, ['mdxFlowExpression', 'mdxTextExpression'], (node) => {
    const expression = node as Literal;
    if (typeof expression.value !== 'string' || !expression.value) return;
    const localized = localizeUrlsInExpressionSource(
      expression.value,
      transformAsset,
      []
    );
    addReplacement(
      mdxContent,
      replacements,
      expression,
      expression.value,
      localized
    );
  });

  let content = mdxContent;
  replacements
    .sort((a, b) => b.start - a.start)
    .forEach(({ start, end, text }) => {
      content = content.slice(0, start) + text + content.slice(end);
    });
  return { content, hasChanges: replacements.length > 0 };
}

function mappedOutput(
  filesMap: Record<string, string>,
  source: string
): string | undefined {
  return filesMap[path.relative(process.cwd(), source)] ?? filesMap[source];
}

export async function relocalizeStaticAssetUrls(
  settings: StaticUrlSettings,
  includeFiles?: Set<string>
): Promise<RelocalizedStaticAsset[]> {
  if (
    !settings.options?.localizeStaticUrls ||
    !settings.files ||
    !includeFiles?.size
  ) {
    return [];
  }

  const sourceFiles = settings.files.resolvedPaths;
  const fileMapping = createFileMapping(
    sourceFiles,
    settings.files.placeholderPaths,
    settings.files.transformPaths ?? {},
    settings.files.transformFormats ?? {},
    settings.locales,
    settings.defaultLocale
  );
  const changes: RelocalizedStaticAsset[] = [];

  for (const locale of settings.locales) {
    if (locale === settings.defaultLocale) continue;
    const filesMap = fileMapping[locale];
    if (!filesMap) continue;

    const downloadedAsset = STATIC_ASSET_FILE_TYPES.some((fileType) =>
      (sourceFiles[fileType] ?? []).some((source) => {
        const output = mappedOutput(filesMap, source);
        return output !== undefined && includeFiles.has(output);
      })
    );
    if (!downloadedAsset) continue;

    const localizeAsset = createAssetLocalizer(sourceFiles, filesMap);
    if (!localizeAsset) continue;
    const pages = new Map<string, string>();
    for (const [source, output] of Object.entries(filesMap)) {
      if (PAGE_EXTENSIONS.some((extension) => output.endsWith(extension))) {
        pages.set(output, source);
      }
    }

    await batchProcess(
      [...pages.entries()],
      async ([filePath, sourcePath]) => {
        if (!fs.existsSync(filePath)) return;
        const previousContent = await fs.promises.readFile(filePath, 'utf8');
        const result = transformMdxAssetUrls(
          previousContent,
          filePath,
          settings.defaultLocale,
          settings.options,
          localizeAsset
        );
        if (!result.hasChanges || result.content === previousContent) return;
        await fs.promises.writeFile(filePath, result.content);
        changes.push({
          filePath,
          sourcePath,
          locale,
          previousContent,
          content: result.content,
        });
      },
      FILE_IO_CONCURRENCY
    );
  }

  return changes.sort((a, b) => a.filePath.localeCompare(b.filePath));
}
