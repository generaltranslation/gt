import assert from 'node:assert/strict';
import type ts from 'typescript';

export type Field = { type: string; optional: boolean };

function union(types: string[]) {
  return [...new Set(types)].join(' | ');
}

function signature(declaration: ts.SignatureDeclaration) {
  assert(
    declaration.name && declaration.type,
    'Expected a named SDK declaration'
  );
  assert(
    !declaration.typeParameters,
    'Review generic signatures before publishing'
  );
  const args = declaration.parameters.map((p) => p.getText());
  const name = declaration.name.getText();
  const result = declaration.type.getText();
  const line = `${name}(${args.join(', ')}): ${result}`;
  return line.length <= 80
    ? line
    : `${name}(\n  ${args.join(',\n  ')}\n): ${result}`;
}

export function renderReference(
  page: string,
  declarations: ts.SignatureDeclaration[],
  options?: ReadonlyMap<string, Field>
) {
  const first = declarations[0];
  assert(first, 'Missing SDK signature');
  const block = /^```text title="Signature"\n[^`]*^```$/gm;
  assert.equal(
    page.match(block)?.length,
    1,
    'Expected one SDK signature block'
  );
  const signatures = declarations.map(signature).join('\n\n');
  let next = page.replace(
    block,
    () => '```text title="Signature"\n' + signatures + '\n```'
  );

  const parameters = new Map(options);
  if (!options) {
    for (const [index, param] of first.parameters.entries()) {
      const name = param.name.getText();
      const types = declarations.map((d) => {
        const p = d.parameters[index];
        assert(
          p?.type &&
            p.name.getText() === name &&
            d.parameters.length === first.parameters.length &&
            !!p.questionToken === !!param.questionToken,
          `Incompatible overload for ${name}`
        );
        return p.type.getText();
      });
      parameters.set(name, {
        type: union(types),
        optional: !!param.questionToken,
      });
    }
    const returns = new Set(
      declarations.map((d) => {
        assert(d.type, 'Missing return type');
        return '`' + d.type.getText() + '`';
      })
    );
    const result = /(## Returns \[#returns\]\n\n\*\*Type\*\* )[^\n]+/;
    assert(result.test(next), 'Missing return type');
    next = next.replace(
      result,
      (_, prefix) => prefix + [...returns].join(' or ')
    );
  }

  const table =
    /^\| (Parameter|Option) \| Description \| Type \| Optional \| Default \|\n\|[^\n]*\|\n((?:\|[^\n]+\|\n)+)/m.exec(
      next
    );
  assert(table?.[2], 'Missing SDK parameter table');
  const rows = table[2]
    .trimEnd()
    .split('\n')
    .map((row) => {
      const [label, description, , , fallback, ...extra] = row.split(' | ');
      const name = label?.match(/`(\w+)`/)?.[1];
      assert(name && fallback && !extra.length, `Invalid SDK row: ${row}`);
      const field = parameters.get(name);
      assert(field, `Unknown SDK field: ${name}`);
      parameters.delete(name);
      const { type, optional } = field;
      const detail = new RegExp(
        '^### `' +
          name +
          '`\\n\\n\\*\\*Type\\*\\* `[^`]+` · \\*\\*(Optional|Required)\\*\\*',
        'm'
      );
      assert(detail.test(next), `Missing type detail for ${name}`);
      next = next.replace(
        detail,
        () =>
          `### \`${name}\`\n\n**Type** \`${type}\` · **${optional ? 'Optional' : 'Required'}**`
      );
      return `${label} | ${description} | \`${type.replaceAll('|', '\\|')}\` | ${optional ? 'Yes' : 'No'} | ${fallback}`;
    });
  assert(
    !parameters.size,
    `Undocumented SDK parameters: ${[...parameters.keys()].join(', ')}`
  );
  next = next.replace(table[2], () => rows.join('\n') + '\n');
  assert(
    !/userTokenProvider/i.test(next),
    'Do not publish internal authentication'
  );
  return next;
}
