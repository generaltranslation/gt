import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { dirname, normalize, relative, resolve, sep } from 'node:path';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import type { segmentPaths } from '../segmentPaths';

export type SegmentPaths = NonNullable<ReturnType<typeof segmentPaths>>;

function injectedSegments(file: string, paths: SegmentPaths) {
  const ids = new Set<string>();
  const code = readFileSync(file, 'utf8');
  if (!code.includes('_experimentalSegmentId')) return ids;
  const map = new SourceMap(JSON.parse(readFileSync(file + '.map', 'utf8')));
  t.traverseFast(parse(code), (node) => {
    if (!t.isCallExpression(node) || !t.isSequenceExpression(node.callee))
      return;
    const jsx = node.callee.expressions.at(-1);
    if (
      !t.isMemberExpression(jsx) ||
      !t.isIdentifier(jsx.property) ||
      !['jsx', 'jsxs'].includes(jsx.property.name)
    )
      return;
    const props = node.arguments[1];
    if (!t.isObjectExpression(props)) return;
    const [prop] = props.properties;
    if (
      !t.isObjectProperty(prop) ||
      !t.isIdentifier(prop.key, { name: '_experimentalSegmentId' }) ||
      !t.isStringLiteral(prop.value) ||
      !prop.loc
    )
      return;
    const id = prop.value.value;
    if (!id.startsWith(paths.appDir + '/') || !/\/(page|layout)$/.test(id))
      return;

    // Only the injected prop maps to the opening '<' of the original bare JSX element.
    const { line, column } = prop.loc.start;
    const entry = map.findEntry(line - 1, column);
    if (
      !('originalSource' in entry) ||
      entry.generatedLine !== line - 1 ||
      entry.generatedColumn !== column ||
      !('name' in entry) ||
      entry.name !== prop.key.name
    )
      return;
    // Turbopack escapes [], () and @ in source maps but leaves them literal in segment IDs.
    const mapped = entry.originalSource.replaceAll('/', sep);
    if (normalize(mapped) !== mapped || /%(?!5[bd]|28|29|40)/i.test(mapped))
      return;
    const source = resolve(dirname(file), decodeURIComponent(mapped));
    const path = relative(paths.projectDir, source).replaceAll(sep, '/');
    if (
      path
        .split('/')
        .some(
          (part) =>
            part === '..' || part.startsWith('_') || part === 'node_modules'
        )
    )
      return;
    const extension = path.slice(id.length + 1);
    if (
      path !== id + '.' + extension ||
      !['tsx', 'ts', 'jsx', 'js'].includes(extension) ||
      (paths.pageExtensions && !paths.pageExtensions.includes(extension))
    )
      return;
    const original = readFileSync(source, 'utf8');
    if (
      !original.includes(prop.key.name) &&
      original.split('\n')[entry.originalLine]?.[entry.originalColumn] === '<'
    )
      ids.add(id);
  });
  return ids;
}

export function serverSegments(distDir: string, paths: SegmentPaths) {
  const cache = new Map<string, Set<string>>();
  return (page: string) => {
    const code = readFileSync(resolve(distDir, 'server', page), 'utf8');
    const ids = new Set<string>();
    for (const [, chunk] of code.matchAll(
      /^R\.c\("(server\/chunks\/ssr\/[^"/\\]+\.js)"\)$/gm
    )) {
      const file = resolve(distDir, chunk!);
      let found = cache.get(file);
      if (!found) {
        found = injectedSegments(file, paths);
        cache.set(file, found);
      }
      for (const id of found) ids.add(id);
    }
    return ids;
  };
}
