import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { parseEditions } from './editions.ts';

const DOCS_ROOT = resolve(import.meta.dirname, '..', 'en-US');

// The site build generates these folders from the public OpenAPI spec, so
// they are listed in `pages` but absent here.
const GENERATED_FOLDERS: ReadonlySet<string> = new Set([
  'platform/openapi/reference',
]);

const ALLOWED_META_KEYS = new Set([
  'defaultOpen',
  'description',
  'icon',
  'pages',
  'root',
  'title',
]);

export type StructureFinding = Readonly<{
  file: string;
  message: string;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function metadataDirectory(metaPath: string): string {
  const directory = posix.dirname(metaPath);
  return directory === '.' ? '' : directory;
}

function metadataPath(directory: string): string {
  return directory ? `${directory}/meta.json` : 'meta.json';
}

function resolveEntryBase(metaPath: string, entry: string): string {
  return posix.normalize(
    posix.join(metadataDirectory(metaPath), entry.slice(2))
  );
}

function getPages(
  meta: Record<string, unknown>
): readonly string[] | undefined {
  if (
    !Array.isArray(meta.pages) ||
    !meta.pages.every((page) => typeof page === 'string')
  ) {
    return undefined;
  }
  return meta.pages;
}

// The site rejects a page whose frontmatter does not parse or lacks a title.
function findFrontmatterIssue(content: string): string | undefined {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1];
  if (frontmatter === undefined) {
    return 'Page must start with a YAML frontmatter block.';
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(frontmatter);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return `Frontmatter must be valid YAML: ${message}`;
  }

  if (!isRecord(parsed)) return 'Frontmatter must be a YAML mapping.';
  if (typeof parsed.title !== 'string' || parsed.title.trim() === '') {
    return 'Frontmatter must define a non-empty string title.';
  }
  if (
    parsed.description !== undefined &&
    typeof parsed.description !== 'string'
  ) {
    return 'Frontmatter description must be a string.';
  }
  return undefined;
}

function findEntryCandidates(
  files: ReadonlyMap<string, string>,
  metaPath: string,
  entry: string
): string[] {
  const base = resolveEntryBase(metaPath, entry);
  return [`${base}.mdx`, `${base}.md`, `${base}/meta.json`].filter((path) =>
    files.has(path)
  );
}

function findImmediateNavigableChildren(
  files: ReadonlyMap<string, string>,
  metaPath: string
): string[] {
  const directory = metadataDirectory(metaPath);
  const prefix = directory ? `${directory}/` : '';
  const children = new Set<string>();

  for (const path of files.keys()) {
    if (!path.startsWith(prefix)) continue;
    const childPath = path.slice(prefix.length);

    if (!childPath.includes('/') && /\.(md|mdx)$/.test(childPath)) {
      children.add(childPath.replace(/\.(md|mdx)$/, ''));
      continue;
    }

    const folderMatch = /^([^/]+)\/meta\.json$/.exec(childPath);
    if (folderMatch?.[1]) children.add(folderMatch[1]);
  }

  return [...children].sort();
}

export function validateDocsStructure(
  files: ReadonlyMap<string, string>
): StructureFinding[] {
  const findings: StructureFinding[] = [];
  const metaPaths = [...files.keys()]
    .filter((path) => path === 'meta.json' || path.endsWith('/meta.json'))
    .sort();

  function addFinding(file: string, message: string): void {
    findings.push({ file, message });
  }

  const editions = parseEditions(files.get('editions.json') ?? '{}');
  for (const root of editions.roots) {
    if (!files.has(metadataPath(root)))
      addFinding('editions.json', `Missing ${root}/meta.json.`);
  }
  for (const metaPath of metaPaths) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(files.get(metaPath) ?? '');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addFinding(metaPath, `Metadata must contain valid JSON: ${message}`);
      continue;
    }

    if (!isRecord(parsed)) {
      addFinding(metaPath, 'Metadata must be a JSON object.');
      continue;
    }

    for (const key of Object.keys(parsed)) {
      if (!ALLOWED_META_KEYS.has(key)) {
        addFinding(metaPath, `Unsupported metadata key "${key}".`);
      }
    }

    if (metaPath !== 'meta.json') {
      if (typeof parsed.title !== 'string' || parsed.title.length === 0) {
        addFinding(metaPath, 'Metadata must define a non-empty title.');
      }
    }

    if (
      parsed.description !== undefined &&
      typeof parsed.description !== 'string'
    ) {
      addFinding(metaPath, 'Metadata description must be a string.');
    }
    if (parsed.icon !== undefined && typeof parsed.icon !== 'string') {
      addFinding(metaPath, 'Metadata icon must be a string.');
    }
    const directory = metadataDirectory(metaPath);
    if (editions.roots.has(directory)) {
      if (parsed.root !== 'version')
        addFinding(metaPath, 'Edition metadata must have root "version".');
    } else if (parsed.root !== undefined && typeof parsed.root !== 'boolean') {
      addFinding(metaPath, 'Only editions.json roots may use root "version".');
    }
    if (editions.sections.has(directory)) {
      for (const child of findImmediateNavigableChildren(files, metaPath)) {
        if (!editions.roots.has(posix.join(directory, child)))
          addFinding(
            metaPath,
            `Undeclared edition or unversioned child: ${child}.`
          );
      }
    }
    if (
      parsed.defaultOpen !== undefined &&
      typeof parsed.defaultOpen !== 'boolean'
    ) {
      addFinding(metaPath, 'Metadata defaultOpen must be a boolean.');
    }

    const pages = getPages(parsed);
    if (!pages) {
      addFinding(metaPath, 'Metadata pages must be an array of strings.');
      continue;
    }

    if (
      parsed.root === 'version' &&
      !pages.some(
        (page) =>
          page.startsWith('./') &&
          files.has(resolveEntryBase(metaPath, page) + '.mdx')
      )
    ) {
      addFinding(
        metaPath,
        'Edition navigation needs a direct entry page for the version switcher.'
      );
    }
    const seenPages = new Set<string>();
    for (const page of pages) {
      if (seenPages.has(page)) {
        addFinding(metaPath, `Duplicate pages entry "${page}".`);
      }
      seenPages.add(page);

      if (!page.startsWith('./')) continue;
      if (GENERATED_FOLDERS.has(resolveEntryBase(metaPath, page))) continue;
      const candidates = findEntryCandidates(files, metaPath, page);
      if (candidates.length === 0) {
        addFinding(metaPath, `Pages entry "${page}" does not resolve.`);
      } else if (candidates.length > 1) {
        addFinding(
          metaPath,
          `Pages entry "${page}" resolves to multiple files or folders.`
        );
      }
    }

    for (const child of findImmediateNavigableChildren(files, metaPath)) {
      const entry = `./${child}`;
      if (!seenPages.has(entry)) {
        addFinding(
          metaPath,
          `Navigable child "${entry}" is missing from pages.`
        );
      }
    }
  }

  for (const [path, content] of files) {
    if (!/\.(md|mdx)$/.test(path)) continue;
    const frontmatterIssue = findFrontmatterIssue(content);
    if (frontmatterIssue) addFinding(path, frontmatterIssue);

    const parentDirectory = posix.dirname(path);
    const parentMetaPath = metadataPath(
      parentDirectory === '.' ? '' : parentDirectory
    );
    if (!files.has(parentMetaPath)) {
      addFinding(path, `Parent folder is missing ${parentMetaPath}.`);
    }
  }

  for (const metaPath of metaPaths) {
    if (metaPath === 'meta.json') continue;
    const directory = metadataDirectory(metaPath);
    const parent = posix.dirname(directory);
    const parentMetaPath = metadataPath(parent === '.' ? '' : parent);
    if (!files.has(parentMetaPath)) {
      addFinding(metaPath, `Parent folder is missing ${parentMetaPath}.`);
    }
  }

  return findings;
}

export function collectDocsFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(absolutePath);
      } else if (entry.isFile()) {
        const relativePath = relative(root, absolutePath).split(sep).join('/');
        files.set(relativePath, readFileSync(absolutePath, 'utf8'));
      }
    }
  }

  visit(root);
  return files;
}

function main(): void {
  const findings = validateDocsStructure(collectDocsFiles(DOCS_ROOT));
  for (const finding of findings) {
    console.error(
      `::error file=docs/en-US/${finding.file}::${finding.message}`
    );
  }

  if (findings.length > 0) {
    console.error(
      `\nDocumentation structure validation failed with ${findings.length} issue(s).`
    );
    process.exit(1);
  }

  console.log('Documentation structure is valid.');
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main();
}
