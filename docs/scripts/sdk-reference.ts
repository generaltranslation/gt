import assert from 'node:assert/strict';
import type ts from 'typescript';

export type Field = { type: string; optional: boolean };

function methodParameters(declarations: ts.SignatureDeclaration[]) {
  const first = declarations[0];
  assert(first, 'Missing SDK method');
  const parameters = new Map<string, Field>();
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
      type: [...new Set(types)].join(' | '),
      optional: !!param.questionToken,
    });
  }
  return parameters;
}

export const tableMarker =
  /^<SDK(Parameters|Options) from="([^"]+)" symbol="([\w.]+)" \/>$/m;

export function renderReference(
  template: string,
  declarations: ts.SignatureDeclaration[],
  options?: ReadonlyMap<string, Field>
) {
  const parameters = options
    ? new Map(options)
    : methodParameters(declarations);
  const rows = [
    `| ${options ? 'Option' : 'Parameter'} | Description | Type | Optional | Default |`,
    '| --- | --- | --- | --- | --- |',
  ];
  const fieldMarker =
    /^<SDKField name="(\w+)" summary="([^"\n]+)"(?: default="([^"\n]+)")? \/>$/gm;
  const body = template.replace(
    fieldMarker,
    (_, name: string, summary: string, fallback?: string) => {
      const field = parameters.get(name);
      assert(field, `Unknown SDK field: ${name}`);
      parameters.delete(name);
      const { type, optional } = field;
      rows.push(
        `| [\`${name}\`](#${name.toLowerCase()}) | ${summary} | \`${type.replaceAll('|', '\\|')}\` | ${optional ? 'Yes' : 'No'} | ${fallback ?? '—'} |`
      );
      const detail = `### \`${name}\`\n\n**Type** \`${type}\` · **${optional ? 'Optional' : 'Required'}**`;
      return fallback ? `${detail} · **Default** ${fallback}` : detail;
    }
  );
  assert(
    !parameters.size,
    `Undocumented SDK parameters: ${[...parameters.keys()].join(', ')}`
  );
  const returns = declarations.map((d) => {
    assert(
      d.type && !d.typeParameters,
      'Expected a non-generic SDK return type'
    );
    return `\`${d.type.getText()}\``;
  });
  assert(body.includes('<SDKReturns />'), 'Missing SDK return type marker');
  const page = body
    .replace(tableMarker, () => rows.join('\n'))
    .replace(
      '<SDKReturns />',
      () => `**Type** ${[...new Set(returns)].join(' or ')}`
    );
  assert(!page.includes('<SDK'), 'Unresolved SDK marker');
  assert(
    !/userTokenProvider/i.test(page),
    'Do not publish internal authentication'
  );
  return page;
}
