import { statSync } from 'node:fs';
import { checkSource, readManifest, type SourceFile } from './manifest';
import { fail, projectPath } from './scope';

type Options = {
  app: string;
  manifestPath: string;
  fingerprint: string;
  statements: string[];
};

let cache:
  | {
      key: string;
      scope: ReturnType<typeof readManifest>['scope'];
      files: Map<string, SourceFile>;
      statements: Set<string>;
    }
  | undefined;

function snapshot({ app, manifestPath, fingerprint, statements }: Options) {
  const { ino, size, mtimeNs, ctimeNs } = statSync(manifestPath, {
    bigint: true,
  });
  const key = [
    app,
    manifestPath,
    fingerprint,
    ino,
    size,
    mtimeNs,
    ctimeNs,
  ].join('\0');
  if (cache?.key === key) return cache;
  const manifest = readManifest(app, manifestPath);
  if (manifest.fingerprint !== fingerprint)
    fail('Extraction manifest changed during compilation', manifestPath);
  cache = {
    key,
    scope: manifest.scope,
    files: manifest.files,
    statements: new Set(statements),
  };
  return cache;
}

type LoaderContext = {
  resourcePath: string;
  getOptions(): Options;
  addDependency(file: string): void;
};

export function injectEvidence(this: LoaderContext, source: string) {
  const options = this.getOptions();
  this.addDependency(options.manifestPath);
  const { scope, files, statements } = snapshot(options);
  const path = projectPath(scope.root, this.resourcePath);
  const selection = scope.classify(path);
  if (selection === 'excluded')
    fail(
      'An excluded translation source was compiled. Include it in the extraction',
      path
    );
  const file = files.get(path);
  if (!file) {
    if (selection === 'included')
      fail('Missing extraction manifest entry', path);
    return source;
  }
  const offset = checkSource(source, file, true);
  // At one offset, close inner expressions first, then open outer expressions first.
  const edits: { at: number; text: string; order: number }[] = [];
  for (const { start, end, token, jsxChild, id } of file.sites) {
    const prefix = statements.has(id) ? ';' : jsxChild ? '{' : '';
    edits.push({
      at: start - offset,
      text: prefix + '(globalThis.' + token + ',',
      order: source.length - end,
    });
    edits.push({
      at: end - offset,
      text: jsxChild ? ')}' : ')',
      order: -start - 1,
    });
  }
  let output = '';
  let cursor = 0;
  for (const { at, text } of edits.sort(
    (a, b) => a.at - b.at || a.order - b.order
  )) {
    output += source.slice(cursor, at) + text;
    cursor = at;
  }
  return output + source.slice(cursor);
}
