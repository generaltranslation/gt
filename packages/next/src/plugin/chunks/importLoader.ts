import { createHash } from 'node:crypto';
import { parse } from '@babel/parser';
import * as t from '@babel/types';

// Keep export projections next to import() so Turbopack can discard the other exports.
function projection(node: t.CallExpression) {
  const {
    callee,
    arguments: [select],
  } = node;
  if (
    node.arguments.length !== 1 ||
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    !t.isIdentifier(callee.property, { name: 'then' }) ||
    !t.isImportExpression(callee.object) ||
    !t.isArrowFunctionExpression(select) ||
    select.params.length !== 1 ||
    !select.params.every(
      (param) =>
        t.isIdentifier(param) ||
        (t.isObjectPattern(param) &&
          param.properties.every(
            (prop) =>
              t.isObjectProperty(prop) &&
              !prop.computed &&
              t.isIdentifier(prop.value)
          ))
    )
  )
    return;
  const body = select.body;
  if (
    t.isIdentifier(body) ||
    (t.isMemberExpression(body) &&
      t.isIdentifier(body.object) &&
      !body.computed) ||
    (t.isObjectExpression(body) &&
      body.properties.every(
        (p) => t.isObjectProperty(p) && !p.computed && t.isIdentifier(p.value)
      ))
  )
    return callee.object;
}

export function instrumentImports(source: string, file: string) {
  if (!/\bimport\s*\(/.test(source)) return source;
  let ast;
  try {
    ast = parse(source, {
      sourceType: 'unambiguous',
      createImportExpressions: true,
      plugins: [
        'decorators-legacy',
        'decoratorAutoAccessors',
        'typescript',
        ...(/\.[cm]?ts$/.test(file) ? [] : ['jsx' as const]),
      ],
    });
  } catch {
    // Leave syntax that only Next understands unmarked so its chunks stay hoisted.
    return source;
  }
  // Appending an ESM import changes the exports of CommonJS helpers.
  if (ast.program.sourceType !== 'module') return source;
  let name = '__gtJoin';
  while (source.includes(name)) name += '_';
  const edits: { at: number; text: string }[] = [];
  function instrument(node: t.Node) {
    if (t.isDecorator(node)) return t.traverseFast.skip;
    const call = t.isCallExpression(node)
      ? projection(node)
      : t.isImportExpression(node)
        ? node
        : undefined;
    if (!call || !t.isStringLiteral(call.source)) return;
    // Both offsets are present on nodes from the parser.
    const id = createHash('sha256')
      .update(JSON.stringify([file, call.start, call.source.value]))
      .digest('hex')
      .slice(0, 24);
    edits.push(
      { at: node.start!, text: name + '("gt_' + id + '",' },
      { at: node.end!, text: ')' }
    );
    return t.traverseFast.skip;
  }
  // Module evaluation can precede ChunkRoot registration, so leave startup loads uncovered.
  t.traverseFast(ast, (node) => {
    if (!t.isFunction(node)) return;
    // Computed method keys and method decorators run when the object or class is defined.
    for (const parameter of node.params) t.traverseFast(parameter, instrument);
    t.traverseFast(node.body, instrument);
    return t.traverseFast.skip;
  });
  if (!edits.length) return source;
  for (const { at, text } of edits.reverse())
    source = source.slice(0, at) + text + source.slice(at);
  return (
    source +
    '\nimport { joinChunk as ' +
    name +
    ' } from "gt-next/internal/_join";\n'
  );
}
