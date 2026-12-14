import assert from 'node:assert/strict';
import type { Nodes, Root } from 'mdast';
import type { SdkFacts } from './sdk-facts.ts';
import { headingAnchors } from './validate-links.ts';

export function renderReference(
  { content, tree }: { content: string; tree: Root },
  facts: SdkFacts
) {
  const edits: { start: number; end: number; text: string }[] = [];
  function replace(node: Nodes, text: string, last = node) {
    const start = node.position?.start.offset;
    const end = last.position?.end.offset;
    assert(start !== undefined && end !== undefined);
    edits.push({ start, end, text });
  }

  const blocks = tree.children;
  const anchors = headingAnchors(tree);
  function typeLine(name: string) {
    const heading = anchors.get(name);
    const index = heading ? blocks.indexOf(heading) : -1;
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

  if (facts.fields) {
    const { kind, entries } = facts.fields;
    const fields = new Map(entries);
    const labels = {
      parameter: ['Parameter'],
      option: ['Option'],
      property: ['Property', 'Field', 'Option'],
    };
    const table = blocks.find((block) => {
      if (block.type !== 'table') return false;
      const first = block.children[0]?.children[0]?.children[0];
      return first?.type === 'text' && labels[kind].includes(first.value);
    });
    assert(table?.type === 'table', 'Missing ' + kind + ' table');
    const header = table.children[0]?.children.map((cell) => {
      const text = cell.children[0];
      return text?.type === 'text' ? text.value : undefined;
    });
    assert.deepEqual(header?.slice(1), [
      'Description',
      'Type',
      'Optional',
      'Default',
    ]);
    const documented: string[] = [];
    for (const row of table.children.slice(1)) {
      const [key, , type, optional] = row.children;
      const link = key?.children[0];
      const fieldName = link?.type === 'link' && link.children[0];
      assert(
        fieldName &&
          fieldName.type === 'inlineCode' &&
          row.children.length === 5,
        `Invalid ${kind} row`
      );
      const name = fieldName.value;
      const field = fields.get(name);
      assert(field, `Unknown SDK field: ${name}`);
      fields.delete(name);
      documented.push(name);
      assert(
        link && link.url.startsWith('#'),
        'Expected a same-page link for ' + name
      );
      const detail = typeLine(link.url.slice(1));
      if (field.type !== undefined) {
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
      if (field.optional !== undefined) {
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
      `Undocumented SDK ${kind === 'property' ? 'properties' : kind + 's'}: ${[...fields.keys()].join(', ')}`
    );
    if (kind === 'parameter')
      assert.deepEqual(
        documented,
        [...entries.keys()],
        'Parameter order changed'
      );
  }
  if (facts.returns) {
    const line = typeLine(facts.returns.anchor);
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
    replace(
      first,
      facts.returns.types.map((type) => '`' + type + '`').join(' or '),
      last
    );
  }
  // Patch from the end so MDX offsets remain valid and authored formatting survives.
  let page = content;
  let boundary = content.length;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
    assert(
      end <= boundary,
      'SDK edits overlap. Use distinct anchors for each field and the return type.'
    );
    page = page.slice(0, start) + text + page.slice(end);
    boundary = start;
  }
  assert(
    !/userTokenProvider/i.test(page),
    'Do not publish internal authentication'
  );
  return page;
}
