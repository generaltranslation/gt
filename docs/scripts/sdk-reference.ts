import assert from 'node:assert/strict';
import type { Nodes } from 'mdast';
import type ts from 'typescript';
import type { parseSdkPage } from './sdk-pages.ts';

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

export function renderReference(
  { content, tree, infer, symbol }: ReturnType<typeof parseSdkPage>,
  declarations: ts.SignatureDeclaration[],
  options?: ReadonlyMap<string, Field>
) {
  const edits: { start: number; end: number; text: string }[] = [];
  function replace(node: Nodes, text: string, last = node) {
    const start = node.position?.start.offset;
    const end = last.position?.end.offset;
    assert(start !== undefined && end !== undefined);
    edits.push({ start, end, text });
  }

  const blocks = tree.children;
  function typeLine(name: string) {
    const index = blocks.findIndex((block) => {
      if (block.type !== 'heading' || block.children.length !== 1) return false;
      const title = block.children[0];
      return (
        (title?.type === 'inlineCode' || title?.type === 'text') &&
        title.value === name
      );
    });
    const line = blocks[index + 1];
    assert(
      index >= 0 && line?.type === 'paragraph',
      `Missing details for ${name}`
    );
    const label = line.children[0];
    assert(
      label?.type === 'strong' &&
        label.children[0]?.type === 'text' &&
        label.children[0].value === 'Type',
      `Missing type for ${name}`
    );
    return line.children;
  }

  const fields = options ? new Map(options) : methodParameters(declarations);
  const label = options ? 'Option' : 'Parameter';
  const table = blocks.find((block) => {
    if (block.type !== 'table') return false;
    const first = block.children[0]?.children[0]?.children[0];
    return first?.type === 'text' && first.value === label;
  });
  assert(table?.type === 'table', `Missing ${label} table for ${symbol}`);
  const header = table.children[0]?.children.map((cell) => {
    const text = cell.children[0];
    return text?.type === 'text' ? text.value : undefined;
  });
  assert.deepEqual(header, [
    label,
    'Description',
    'Type',
    'Optional',
    'Default',
  ]);
  const documented: string[] = [];
  const order = [...fields.keys()];
  for (const row of table.children.slice(1)) {
    const [key, , type, optional] = row.children;
    const link = key?.children[0];
    const fieldName = link?.type === 'link' && link.children[0];
    assert(
      fieldName && fieldName.type === 'inlineCode' && row.children.length === 5,
      `Invalid row for ${symbol}`
    );
    const name = fieldName.value;
    const field = fields.get(name);
    assert(field, `Unknown SDK field: ${name}`);
    fields.delete(name);
    documented.push(name);
    const detail = typeLine(name);
    if (infer.includes(options ? 'optionTypes' : 'parameterTypes')) {
      const cell = type?.children[0];
      const code = cell?.type === 'link' ? cell.children[0] : cell;
      const value = detail[2];
      assert(
        code?.type === 'inlineCode' && value?.type === 'inlineCode',
        `Expected a type for ${name}`
      );
      replace(code, '`' + field.type.replaceAll('|', '\\|') + '`');
      replace(value, '`' + field.type + '`');
    }
    if (infer.includes('optionality')) {
      const cell = optional?.children[0];
      const flag = detail[4];
      const status = flag?.type === 'strong' && flag.children[0];
      assert(
        cell?.type === 'text' &&
          optional?.children.length === 1 &&
          status &&
          status.type === 'text' &&
          ['Required', 'Optional'].includes(status.value),
        `Expected optionality for ${name}`
      );
      replace(cell, field.optional ? 'Yes' : 'No');
      replace(status, field.optional ? 'Optional' : 'Required');
    }
  }
  assert(
    !fields.size,
    `Undocumented SDK parameters: ${[...fields.keys()].join(', ')}`
  );
  if (!options)
    assert.deepEqual(
      documented,
      order,
      `Parameter order changed for ${symbol}`
    );
  if (infer.includes('returnType')) {
    const returns = declarations.map((d) => {
      assert(
        d.type && !d.typeParameters,
        'Expected a non-generic SDK return type'
      );
      return '`' + d.type.getText() + '`';
    });
    const line = typeLine(options ? 'Client' : 'Returns [#returns]');
    const first = line[2];
    assert(first?.type === 'inlineCode', 'Missing SDK return type');
    let last = first;
    for (let i = 3; i < line.length; i += 2) {
      const separator = line[i];
      const next = line[i + 1];
      if (
        separator?.type !== 'text' ||
        separator.value !== ' or ' ||
        next?.type !== 'inlineCode'
      )
        break;
      last = next;
    }
    replace(first, [...new Set(returns)].join(' or '), last);
  }
  // Patch from the end so MDX offsets remain valid and authored formatting survives.
  let page = content;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
    page = page.slice(0, start) + text + page.slice(end);
  }
  assert(
    !/userTokenProvider/i.test(page),
    'Do not publish internal authentication'
  );
  return page;
}
