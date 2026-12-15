import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import type { HashEntry } from '../hash-extraction/extractHashes';

export type ChunkHashes = Readonly<Record<string, readonly HashEntry[]>>;

// Restrict candidates to simple Turbopack chunks consisting entirely of direct client module factories.
function factories(ast: t.File) {
  let body = ast.program.body;
  const first = body[0];
  if (
    body.length === 1 &&
    t.isExpressionStatement(first) &&
    t.isCallExpression(first.expression) &&
    t.isArrowFunctionExpression(first.expression.callee) &&
    t.isBlockStatement(first.expression.callee.body)
  ) {
    body = first.expression.callee.body.body;
  }
  const statement = body[0];
  if (body.length !== 1 || !t.isExpressionStatement(statement)) return [];
  const node = statement.expression;
  if (
    !t.isCallExpression(node) ||
    !t.isMemberExpression(node.callee) ||
    !t.isIdentifier(node.callee.property, { name: 'push' })
  )
    return [];
  const target = node.callee.object;
  if (
    !t.isLogicalExpression(target) ||
    !t.isMemberExpression(target.left) ||
    !t.isIdentifier(target.left.property, { name: 'TURBOPACK' })
  )
    return [];
  const [array] = node.arguments;
  if (!t.isArrayExpression(array)) return [];
  const [script, ...items] = array.elements;
  if (!t.isConditionalExpression(script)) return [];
  for (let i = 0; i < items.length; i += 2) {
    const id = items[i];
    if (!t.isNumericLiteral(id) || !t.isArrowFunctionExpression(items[i + 1]))
      return [];
  }
  return items
    .filter((item) => t.isNumericLiteral(item))
    .map((item) => item.value);
}

function knownHashes(node: t.CallExpression, known: Set<t.Node>) {
  const [options, props] = node.arguments;
  if (
    t.isObjectExpression(props) &&
    t.isMemberExpression(options) &&
    t.isIdentifier(options.property, { name: 'T' })
  ) {
    for (const prop of props.properties) {
      if (
        t.isObjectProperty(prop) &&
        t.isIdentifier(prop.key, { name: '_hash' })
      )
        known.add(prop.value);
    }
  }
  // An unmarked local tag can be a minified msg call even when extraction reports T_FUNCTION.
  if (
    t.isObjectExpression(options) &&
    options.properties.some(
      (prop) =>
        t.isObjectProperty(prop) &&
        t.isIdentifier(prop.key) &&
        ['$_tree', '$_t'].includes(prop.key.name)
    )
  ) {
    for (const prop of options.properties) {
      if (
        t.isObjectProperty(prop) &&
        t.isIdentifier(prop.key, { name: '$_hash' })
      )
        known.add(prop.value);
    }
  }
}

export function clientChunks(distDir: string, chunks: ChunkHashes) {
  const seen = new Set<number>();
  const referenced = new Set<number>();
  const excluded = new Set<string>();
  const ambiguous = new Set<string>();
  const modules = new Map<string, number[]>();
  const byModule = new Map<number, string>();
  for (const [file, hashes] of Object.entries(chunks)) {
    const code = readFileSync(join(distDir, file), 'utf8');
    const ast = parse(code, {
      sourceType: 'unambiguous',
      attachComment: false,
    });
    if (hashes.length) modules.set(file, factories(ast));
    const known = new Set<t.Node>();
    t.traverseFast(ast, (node) => {
      if (t.isCallExpression(node)) knownHashes(node, known);
      // An async loader can reference an already-loaded module by numeric ID with no file path.
      if (t.isNumericLiteral(node)) {
        if (seen.has(node.value)) referenced.add(node.value);
        seen.add(node.value);
      }
      if (t.isStringLiteral(node) || t.isTemplateElement(node)) {
        const value = t.isStringLiteral(node) ? node.value : node.value.cooked;
        if (!value) return;
        if (/^[0-9a-f]{16}$/.test(value) && !known.has(node))
          ambiguous.add(value);
        for (const [path] of value.matchAll(/static\/chunks\/[\w~./-]+\.m?js/g))
          excluded.add(path);
      }
    });
  }
  for (const [file, ids] of modules) {
    if (!ids.length || ids.some((id) => referenced.has(id))) excluded.add(file);
    else for (const id of ids) byModule.set(id, file);
  }
  return { modules, byModule, excluded, ambiguous };
}
