import { parse } from '@babel/parser';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../console/logger.js';
import { Libraries } from '../types/libraries.js';

type SetupViteSPAOptions = {
  appDirectory: string;
  configFilepath: string;
  defaultLocale: string;
  locales: string[];
  translationsDir?: string;
  previousTranslationsDir?: string;
};

// The entry of gt-react for an app that reloads to change locale.
const GT_REACT_SPA = `${Libraries.GT_REACT}/spa`;
const defaultBootstrapFilename = 'gt-entry.ts';
const alternateBootstrapFilename = 'gt-bootstrap.ts';
const defaultSourceDirectory = 'src';

function getBootstrapConflictError(filename: string): string {
  return createDiagnosticMessage({
    source: 'gt',
    severity: 'Error',
    whatHappened: 'The Vite bootstrap file already exists',
    why: `GT will not overwrite an existing src/${filename} file`,
    fix: 'Move or rename that file and rerun `npx gt@latest`',
  });
}

function getLoaderContent(translationsImport: string): string {
  return `export default async function loadTranslations(locale: string) {
  const translations = await import(\`${translationsImport}/\${locale}.json\`);
  return translations.default;
}
`;
}

/**
 * Top-level statements, or undefined for syntax this inspector cannot parse
 * but Vite may accept, such as decorators.
 */
export function parseModule(content: string, filename: string) {
  try {
    return parse(content, {
      sourceType: 'module',
      // JSX would reject `<T>x` assertions, which .ts files may use.
      plugins: /\.[cm]?ts$/i.test(filename)
        ? ['typescript']
        : ['typescript', 'jsx'],
    }).program.body;
  } catch {
    return undefined;
  }
}

export function toRelativeImport(
  fromDirectory: string,
  toPath: string
): string {
  const relativePath = path
    .relative(fromDirectory, toPath)
    .split(path.sep)
    .join(path.posix.sep);
  return relativePath.startsWith('.') ? relativePath : `./${relativePath}`;
}

function getEntryPath(appDirectory: string, source: string): string {
  const sourcePath = source.replace(/[?#].*$/, '');
  return sourcePath.startsWith('/')
    ? path.resolve(appDirectory, `.${sourcePath}`)
    : path.resolve(appDirectory, sourcePath);
}

function getBootstrapContent(
  configImport: string,
  entryImport: string,
  loaderExport: ViteLoaderExport
): string {
  const loaderImport = loaderExport
    ? `import ${loaderExport === 'default' ? 'loadTranslations' : '{ loadTranslations }'} from './loadTranslations';\n`
    : '';
  return `import { initializeGTSPA } from '${GT_REACT_SPA}';
import gtConfig from '${configImport}';
${loaderImport}
await initializeGTSPA(${loaderExport ? '{ ...gtConfig, loadTranslations }' : 'gtConfig'});

await import('${entryImport}');
`;
}

function getGeneratedBootstrapEntry(bootstrap: string): string | undefined {
  const content = bootstrap.replace(/\r\n/g, '\n').trimEnd();
  const config = content.match(
    /import gtConfig from '(\.\.?\/[^'\r\n]+\.json)';/
  )?.[1];
  const entry = content.match(/await import\('(\.\.?\/[^'\r\n]+)'\);/)?.[1];
  if (!config || !entry) return undefined;
  for (const loader of [undefined, 'default', 'loadTranslations'] as const) {
    if (content === getBootstrapContent(config, entry, loader).trimEnd())
      return entry;
  }
  return undefined;
}

function getModuleEntry(indexHtml: string): {
  script: string;
  source: string;
} {
  const moduleScripts = indexHtml.match(
    /<script\b[^>]*\btype=(['"])module\1[^>]*>\s*<\/script>/gi
  );
  for (const script of moduleScripts ?? []) {
    const source = script.match(/\bsrc=(['"])([^'"]+)\1/i)?.[2];
    if (source) return { script, source };
  }

  throw new Error(
    createDiagnosticMessage({
      source: 'gt',
      severity: 'Error',
      whatHappened: 'No Vite module entry was found in index.html',
      fix: 'Add a module script for the app entry and rerun `npx gt@latest`',
    })
  );
}

/**
 * Reads the Vite entry and bootstrap without writing, so setup can report an
 * unsupported layout before changing any file.
 */
export async function inspectViteSPA(appDirectory: string) {
  const indexHtmlPath = path.join(appDirectory, 'index.html');
  const sourceDirectory = path.join(appDirectory, defaultSourceDirectory);
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: 'This is not a Vite single-page app',
        why: 'index.html was not found',
        reassurance: 'Nothing was changed',
        fix: 'Rerun `npx gt@latest init` with `--framework` set to your framework, or set up GT manually',
      })
    );
  }
  const indexHtml = await fs.promises.readFile(indexHtmlPath, 'utf8');
  const { script, source } = getModuleEntry(indexHtml);
  const declaredEntryPath = getEntryPath(appDirectory, source);
  const declaredEntryImport = toRelativeImport(
    sourceDirectory,
    declaredEntryPath
  ).replace(/\.(?:[cm]?[jt]sx?)$/i, '');
  const configuredBootstrap = source.match(
    /^\/?src\/(gt-entry\.ts|gt-bootstrap\.ts)(?:[?#].*)?$/
  )?.[1];
  let customBootstrap: string | undefined;
  if (!configuredBootstrap && fs.existsSync(declaredEntryPath)) {
    const entry = await fs.promises.readFile(declaredEntryPath, 'utf8');
    const mentionsInitializer = entry.includes('initializeGTSPA');
    // Unparseable entries fall back to the text check: a false positive only
    // asks for manual review, while a miss would initialize GT twice.
    const importsInitializer =
      parseModule(entry, declaredEntryPath)?.some(
        (statement) =>
          statement.type === 'ImportDeclaration' &&
          // The main entry had it before gt-react/spa did, and an app that still imports it there has its own bootstrap too.
          [GT_REACT_SPA, Libraries.GT_REACT].includes(statement.source.value) &&
          statement.importKind !== 'type' &&
          statement.specifiers.some(
            (specifier) =>
              (specifier.type === 'ImportNamespaceSpecifier' &&
                mentionsInitializer) ||
              (specifier.type === 'ImportSpecifier' &&
                specifier.importKind !== 'type' &&
                specifier.imported.type === 'Identifier' &&
                specifier.imported.name === 'initializeGTSPA')
          )
      ) ?? mentionsInitializer;
    if (importsInitializer) {
      customBootstrap = path.relative(appDirectory, declaredEntryPath);
    }
  }
  const isAlreadyConfigured = configuredBootstrap !== undefined;
  const bootstrapFilename =
    configuredBootstrap ??
    (declaredEntryImport === './gt-entry'
      ? alternateBootstrapFilename
      : defaultBootstrapFilename);
  const bootstrapPath = path.join(sourceDirectory, bootstrapFilename);
  let generatedEntry: string | undefined;

  if (!customBootstrap && fs.existsSync(bootstrapPath)) {
    const existing = await fs.promises.readFile(bootstrapPath, 'utf8');
    generatedEntry = getGeneratedBootstrapEntry(existing);
    if (!generatedEntry) {
      if (!isAlreadyConfigured)
        throw new Error(getBootstrapConflictError(bootstrapFilename));
      customBootstrap = path.relative(appDirectory, bootstrapPath);
    }
  }

  const entryImport =
    isAlreadyConfigured && !customBootstrap
      ? generatedEntry
      : declaredEntryImport;
  if (!entryImport) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: 'The existing Vite bootstrap has no app entry import',
        fix: 'Restore the app entry import and rerun `npx gt@latest`',
      })
    );
  }
  return {
    indexHtmlPath,
    sourceDirectory,
    indexHtml,
    script,
    source,
    isAlreadyConfigured,
    customBootstrap,
    bootstrapFilename,
    bootstrapPath,
    entryImport,
  };
}

/** Adds an empty JSON file for each missing non-default locale. */
export async function writeTranslationStubs({
  appDirectory,
  defaultLocale,
  locales,
  translationsDir,
}: Pick<SetupViteSPAOptions, 'appDirectory' | 'defaultLocale' | 'locales'> & {
  translationsDir: string;
}): Promise<void> {
  const translationsPath = path.resolve(appDirectory, translationsDir);
  await fs.promises.mkdir(translationsPath, { recursive: true });
  for (const locale of new Set(locales)) {
    if (locale === defaultLocale) continue;
    const stubPath = path.join(translationsPath, `${locale}.json`);
    if (!fs.existsSync(stubPath)) {
      await fs.promises.writeFile(stubPath, '{}\n');
    }
  }
}

export type ViteLoaderResult =
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'custom'
  | 'missing';

/**
 * Points the generated loadTranslations.ts in sourceDirectory (src by
 * default) at translationsDir and adds empty locale stubs. Only a template
 * matching the previous config is refreshed; other existing loaders are left
 * unchanged. An absent loader is only created with `create`.
 */
export async function writeViteLoader({
  appDirectory,
  defaultLocale,
  locales,
  translationsDir,
  previousTranslationsDir,
  create,
  sourceDirectory = defaultSourceDirectory,
}: Omit<SetupViteSPAOptions, 'configFilepath' | 'translationsDir'> & {
  translationsDir: string;
  create: boolean;
  sourceDirectory?: string;
}): Promise<ViteLoaderResult> {
  const loaderDirectory = path.join(appDirectory, sourceDirectory);
  const translationsPath = path.resolve(appDirectory, translationsDir);
  const loaderPath = path.join(loaderDirectory, 'loadTranslations.ts');
  const existingLoader = fs.existsSync(loaderPath)
    ? await fs.promises.readFile(loaderPath, 'utf8')
    : undefined;
  if (existingLoader === undefined && !create) return 'missing';
  const content = getLoaderContent(
    toRelativeImport(loaderDirectory, translationsPath)
  );
  const previousContent =
    previousTranslationsDir === undefined
      ? undefined
      : getLoaderContent(
          toRelativeImport(
            loaderDirectory,
            path.resolve(appDirectory, previousTranslationsDir)
          )
        );
  const normalizedLoader = existingLoader?.replace(/\r\n/g, '\n').trimEnd();
  const custom =
    existingLoader !== undefined &&
    normalizedLoader !== content.trimEnd() &&
    normalizedLoader !== previousContent?.trimEnd();

  // Stubs first, so a directory failure leaves no loader pointing at it.
  await writeTranslationStubs({
    appDirectory,
    defaultLocale,
    locales,
    translationsDir,
  });
  if (custom) return 'custom';
  if (existingLoader === content) return 'unchanged';
  await fs.promises.writeFile(loaderPath, content);
  return existingLoader === undefined ? 'created' : 'updated';
}

export type ViteLoaderExport = 'default' | 'loadTranslations' | undefined;

/** The generated loader's export, or a custom loader's own if it has one. */
export async function getViteLoaderExport(
  appDirectory: string,
  loader: ViteLoaderResult,
  sourceDirectory = defaultSourceDirectory
): Promise<ViteLoaderExport> {
  return loader === 'custom'
    ? getLoaderExport(
        await fs.promises.readFile(
          path.join(appDirectory, sourceDirectory, 'loadTranslations.ts'),
          'utf8'
        )
      )
    : 'default';
}

export function getLoaderExport(
  content: string,
  filename = 'loadTranslations.ts'
): ViteLoaderExport {
  const statements = parseModule(content, filename);
  if (!statements) return undefined;
  const names = new Set<string>();
  for (const statement of statements) {
    // @babel/types omits the interface form the parser emits, which is erased
    // at compile time and leaves no runtime default export.
    if (
      statement.type === 'ExportDefaultDeclaration' &&
      (statement.declaration.type as string) !== 'TSInterfaceDeclaration'
    )
      names.add('default');
    if (
      statement.type !== 'ExportNamedDeclaration' ||
      statement.exportKind === 'type'
    )
      continue;
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === 'ExportSpecifier' &&
        specifier.exportKind !== 'type'
      ) {
        names.add(
          specifier.exported.type === 'Identifier'
            ? specifier.exported.name
            : specifier.exported.value
        );
      }
    }
    const declaration = statement.declaration;
    if (
      declaration?.type === 'FunctionDeclaration' &&
      !declaration.declare &&
      declaration.id
    ) {
      names.add(declaration.id.name);
    }
    if (declaration?.type === 'VariableDeclaration' && !declaration.declare) {
      for (const variable of declaration.declarations) {
        if (variable.id.type === 'Identifier') names.add(variable.id.name);
      }
    }
  }
  if (names.has('default')) return 'default';
  if (names.has('loadTranslations')) return 'loadTranslations';
  return undefined;
}

export async function setupViteSPA({
  appDirectory,
  configFilepath,
  defaultLocale,
  locales,
  translationsDir,
  previousTranslationsDir,
}: SetupViteSPAOptions): Promise<{
  loader?: ViteLoaderResult;
  manualAction?: string;
}> {
  const {
    indexHtmlPath,
    sourceDirectory,
    indexHtml,
    script,
    source,
    isAlreadyConfigured,
    customBootstrap,
    bootstrapFilename,
    bootstrapPath,
    entryImport,
  } = await inspectViteSPA(appDirectory);

  // An app-owned initializer may have custom imports and options. Nesting a
  // generated initializer around it would initialize GT twice.
  if (customBootstrap) {
    return {
      manualAction: `Verify the existing GT bootstrap ${customBootstrap} uses ${configFilepath}${translationsDir ? ` and loads translations from ${translationsDir}` : ' with CDN loading'}`,
    };
  }

  await fs.promises.mkdir(sourceDirectory, { recursive: true });

  let loaderExport: ViteLoaderExport;
  let loader: ViteLoaderResult | undefined;
  if (translationsDir) {
    loader = await writeViteLoader({
      appDirectory,
      defaultLocale,
      locales,
      translationsDir,
      previousTranslationsDir,
      create: true,
    });
    loaderExport = await getViteLoaderExport(appDirectory, loader);
    if (!loaderExport) {
      return {
        loader,
        manualAction: `Update your custom src/loadTranslations.ts to load translations from ${translationsDir} and export a default or named loadTranslations function, then rerun gt init`,
      };
    }
  }

  const configImport = toRelativeImport(
    sourceDirectory,
    path.resolve(appDirectory, configFilepath)
  );
  await fs.promises.writeFile(
    bootstrapPath,
    getBootstrapContent(configImport, entryImport, loaderExport)
  );

  if (!isAlreadyConfigured) {
    const updatedScript = script.replace(source, `/src/${bootstrapFilename}`);
    await fs.promises.writeFile(
      indexHtmlPath,
      indexHtml.replace(script, updatedScript)
    );
  }

  logger.success('Configured initializeGTSPA for this Vite application.');
  return {
    loader,
    ...(loader === 'custom' && {
      manualAction: `Verify your preserved custom src/loadTranslations.ts loads translations from ${translationsDir}`,
    }),
  };
}
