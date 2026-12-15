import { strict as assert } from 'node:assert';
import { parse } from '@babel/parser';
import * as t from '@babel/types';

function properties(node: t.Node | undefined) {
  assert(t.isObjectExpression(node));
  const result = new Map<string, t.Expression>();
  for (const field of node.properties) {
    assert(
      t.isObjectProperty(field) &&
        t.isStringLiteral(field.key) &&
        t.isExpression(field.value)
    );
    assert(!result.has(field.key.value));
    result.set(field.key.value, field.value);
  }
  return result;
}

function index(node: t.Node | null | undefined) {
  assert(
    t.isNumericLiteral(node) &&
      Number.isSafeInteger(node.value) &&
      node.value >= 0
  );
  return node.value;
}

// Next 16.5.1 compresses the manifest into prefix, string, range and list tables inside an IIFE.
export function clientReferences(source: string) {
  const program = parse(source).program;
  assert(program.body.length === 1);
  const [statement] = program.body;
  assert(
    t.isExpressionStatement(statement) &&
      t.isCallExpression(statement.expression)
  );
  const fn = statement.expression.callee;
  assert(t.isArrowFunctionExpression(fn) && t.isBlockStatement(fn.body));
  const tables = new Map<string, t.Expression>();
  const last = fn.body.body.at(-1);
  assert(
    t.isExpressionStatement(last) &&
      t.isAssignmentExpression(last.expression) &&
      t.isIdentifier(last.expression.right, { name: 'm' })
  );
  for (const decl of fn.body.body.slice(0, -1)) {
    assert(t.isVariableDeclaration(decl, { kind: 'const' }));
    for (const { id, init } of decl.declarations) {
      assert(t.isIdentifier(id) && init && !tables.has(id.name));
      tables.set(id.name, init);
    }
  }

  const s = tables.get('s');
  assert(t.isArrayExpression(s));
  const strings = s.elements.map((node) => {
    if (t.isStringLiteral(node)) return node.value;
    assert(
      t.isBinaryExpression(node, { operator: '+' }) &&
        t.isIdentifier(node.left) &&
        t.isStringLiteral(node.right)
    );
    const prefix = tables.get(node.left.name);
    assert(t.isStringLiteral(prefix));
    return prefix.value + node.right.value;
  });

  function files(node: t.Node | null | undefined): string[] {
    if (t.isArrayExpression(node))
      return node.elements.map((item) => {
        assert(
          t.isMemberExpression(item) &&
            t.isIdentifier(item.object, { name: 's' })
        );
        const file = strings[index(item.property)];
        assert(file);
        return file;
      });
    assert(
      t.isCallExpression(node) && t.isIdentifier(node.callee, { name: 'r' })
    );
    const args = node.arguments.map(index);
    const result: string[] = [];
    for (let i = 0; i < args.length; i += 2) {
      const start = args[i]!;
      const end = start + args[i + 1]!;
      assert(
        end <= strings.length && result.length + end - start <= strings.length
      );
      result.push(...strings.slice(start, end));
    }
    return result;
  }

  const m = properties(tables.get('m'));
  const lists = tables.get('l');
  assert(t.isArrayExpression(lists));
  const entries = new Map<string, string[]>();
  for (const [name, value] of properties(m.get('entryJSFiles'))) {
    if (
      t.isMemberExpression(value) &&
      t.isIdentifier(value.object, { name: 'l' })
    ) {
      entries.set(name, files(lists.elements[index(value.property)]));
    } else entries.set(name, files(value));
  }
  const modules = new Set<number>();
  for (const ref of properties(m.get('clientModules')).values()) {
    assert(
      t.isCallExpression(ref) &&
        t.isIdentifier(ref.callee, { name: 'e' }) &&
        ref.arguments.length === 2
    );
    modules.add(index(ref.arguments[0]));
  }
  return { entries, modules };
}
