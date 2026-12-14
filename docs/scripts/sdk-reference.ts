import assert from 'node:assert/strict';
import type { Heading, Nodes, Root, TableCell } from 'mdast';
import type { SdkFacts } from './sdk-facts.ts';
import type { SdkReference } from './sdk-frontmatter.ts';
import { headingAnchors } from './validate-links.ts';

function selectTable(
  tree: Root,
  anchors: Map<string, Heading>,
  facts: SdkFacts,
  anchor?: string
) {
  const section = anchor ? anchors.get(anchor) : undefined;
  if (anchor) assert(section, `Missing table section #${anchor}.`);
  const labels =
    facts.kind === 'function'
      ? ['Parameter', 'Option']
      : ['Property', 'Field', 'Option'];
  let heading: Heading | undefined;
  const candidates = [];
  for (const block of tree.children) {
    if (block.type === 'heading') heading = block;
    if (block.type !== 'table' || (section && section !== heading)) continue;
    const label = block.children[0]?.children[0]?.children[0];
    if (label?.type !== 'text') continue;
    if (facts.kind === 'object' && label.value === 'Parameter') {
      throw new Error(
        'A Parameter table needs a function or method, not an object.'
      );
    }
    if (labels.includes(label.value)) {
      candidates.push({ table: block, label: label.value, heading });
    }
  }
  if (candidates.length > 1) {
    const locations = candidates.map(({ heading, table }) => {
      const id = [...anchors].find(([, node]) => node === heading)?.[0];
      return id ? `#${id}` : `line ${table.position?.start.line}`;
    });
    throw new Error(
      `Multiple SDK tables (${locations.join(', ')}). Use sdk.tableAnchor to select a section.`
    );
  }
  if (anchor) assert(candidates.length, `Missing SDK table under #${anchor}.`);
  return candidates[0];
}

export function renderReference(
  { content, tree }: { content: string; tree: Root },
  facts: SdkFacts,
  sdk: Pick<SdkReference, 'tableAnchor' | 'returnAnchor'>
) {
  const anchors = headingAnchors(tree);
  const edits: { start: number; end: number; text: string }[] = [];
  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  function replace(node: Nodes, text: string, last = node) {
    const start = node.position?.start.offset;
    const end = last.position?.end.offset;
    assert(start !== undefined && end !== undefined);
    edits.push({ start, end, text });
  }

  function cellValue(cell: TableCell, text: string) {
    const child = cell.children[0];
    if (!child) {
      // GFM cell spans include the leading pipe, but not the next cell's pipe.
      replace(cell, `| ${text} `);
      return;
    }
    const value = child.type === 'link' ? child.children[0] : child;
    assert(
      cell.children.length === 1 &&
        (value?.type === 'inlineCode' || value?.type === 'text'),
      'Expected a single SDK table value.'
    );
    replace(value, text);
  }

  const used = new Set<Heading>();
  function typeLine(anchor: string, initial: string) {
    const heading = anchors.get(anchor);
    const index = heading ? tree.children.indexOf(heading) : -1;
    assert(heading && index >= 0, `Missing details for #${anchor}.`);
    assert(
      !used.has(heading),
      `SDK sections share the same anchor #${anchor}.`
    );
    used.add(heading);
    const line = tree.children[index + 1];
    const label = line?.type === 'paragraph' && line.children[0];
    if (
      line?.type === 'paragraph' &&
      label &&
      label.type === 'strong' &&
      label.children[0]?.type === 'text' &&
      label.children[0].value === 'Type'
    ) {
      return line.children;
    }
    const end = heading.position?.end.offset;
    assert(end !== undefined);
    edits.push({
      start: end,
      end,
      text: `${newline}${newline}**Type** ${initial}`,
    });
  }

  const selected = selectTable(tree, anchors, facts, sdk.tableAnchor);
  if (selected) {
    const { table, label } = selected;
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
    const fields =
      facts.kind === 'object'
        ? facts.properties()
        : label === 'Parameter'
          ? facts.parameters()
          : facts.options();
    const order = [...fields.keys()];
    const documented: string[] = [];
    for (const row of table.children.slice(1)) {
      const [key, , type, optional, fallback] = row.children;
      const link = key?.children[0];
      assert(
        link?.type === 'link' &&
          link.url.startsWith('#') &&
          link.children[0]?.type === 'inlineCode' &&
          type &&
          optional &&
          fallback &&
          row.children.length === 5,
        `Expected a linked ${label} row with five cells.`
      );
      const name = link.children[0].value;
      const field = fields.get(name);
      assert(field, `Unknown SDK field: ${name}`);
      fields.delete(name);
      documented.push(name);
      assert(
        !/[\r\n`]/.test(field.type),
        `Cannot safely format the type of ${name} in a table.`
      );
      cellValue(type, `\`${field.type.replaceAll('|', '\\|')}\``);
      cellValue(optional, field.optional ? 'Yes' : 'No');
      const code = `\`${field.type}\``;
      const status = field.optional ? 'Optional' : 'Required';
      const start = fallback.children[0]?.position?.start.offset;
      const end = fallback.children.at(-1)?.position?.end.offset;
      const value =
        start !== undefined && end !== undefined
          ? content.slice(start, end)
          : '';
      const suffix = value && value !== '—' ? ` · **Default** ${value}` : '';
      const detail = typeLine(
        link.url.slice(1),
        `${code} · **${status}**${suffix}`
      );
      if (!detail) continue;
      const flag = detail[4];
      const word = flag?.type === 'strong' && flag.children[0];
      assert(
        detail[2]?.type === 'inlineCode' &&
          word &&
          word.type === 'text' &&
          ['Required', 'Optional'].includes(word.value),
        `Malformed type line for ${name}.`
      );
      replace(detail[2], code);
      replace(word, status);
    }
    assert(
      !fields.size,
      `Undocumented SDK ${label === 'Property' ? 'properties' : label.toLowerCase() + 's'}: ${[...fields.keys()].join(', ')}`
    );
    if (label === 'Parameter')
      assert.deepEqual(documented, order, 'Parameter order changed');
  }

  if (sdk.returnAnchor || anchors.has('returns')) {
    assert(facts.kind === 'function', 'An object has no return type.');
    const types = facts
      .returns()
      .map((type) => `\`${type}\``)
      .join(' or ');
    const line = typeLine(sdk.returnAnchor ?? 'returns', types);
    if (line) {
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
      replace(first, types, last);
    }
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
