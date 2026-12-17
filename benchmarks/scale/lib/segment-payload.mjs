import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { attribute, elements, textContent } from './runner/html.mjs';

export function bytes(text) {
  return {
    raw: Buffer.byteLength(text),
    gzip: gzipSync(text, { level: 9 }).length,
  };
}

// Next can split one Flight row across multiple script tags.
function flightText(nodes) {
  const prefix = 'self.__next_f.push([1,';
  let text = '';
  for (const node of nodes) {
    if (node.nodeName !== 'script') continue;
    const body = node.childNodes.map((child) => child.value).join('');
    if (body.startsWith(prefix)) {
      assert(body.endsWith('])'), 'Unexpected Next.js Flight frame');
      text += JSON.parse(body.slice(prefix.length, -2));
    }
  }
  return text;
}

export function checkRendered(actual, reference, label) {
  assert(actual.text === reference.text, 'Rendered text changed on ' + label);
  assert.deepEqual(
    actual.searchLabels,
    reference.searchLabels,
    'Search labels changed on ' + label
  );
}

export function measurePage(html, route, catalog, expected) {
  const nodes = elements(html);
  const root = nodes.find((n) => n.nodeName === 'html');
  assert.equal(root && attribute(root, 'lang'), 'fr', route);
  assert(
    nodes.some((n) => attribute(n, 'data-bench-page') === route),
    'Wrong page for ' + route
  );
  const text = textContent(root);
  const searchLabels = nodes
    .filter(
      (node) =>
        node.nodeName === 'input' && attribute(node, 'type') === 'search'
    )
    .map((node) => attribute(node, 'aria-label'));
  assert(
    text.includes(expected.client) && text.includes(expected.server),
    'Missing localized shell on ' + route
  );
  if (expected.page)
    assert(text.includes(expected.page), 'Missing page canary on ' + route);

  const props = [];
  const keys = new Set();
  for (const row of flightText(nodes).split('\n')) {
    if (!row.includes('"translations":') && !row.includes('"imports":'))
      continue;
    JSON.parse(row.slice(row.indexOf(':') + 1), (name, value) => {
      if (name === 'imports')
        assert.deepEqual(value, {}, 'Unexpected lazy import index');
      if (name === 'translations') {
        const entries = value.fr ?? value;
        for (const [hash, message] of Object.entries(entries)) {
          assert(
            Object.hasOwn(catalog, hash),
            'Unknown translation key ' + hash
          );
          assert.deepEqual(
            message,
            catalog[hash],
            'Wrong translation for ' + hash
          );
          keys.add(hash);
        }
        // Match the launch benchmark: count the escaped values, including duplicate copies.
        props.push(JSON.stringify(JSON.stringify(value)).slice(1, -1));
      }
      return value;
    });
  }
  assert(keys.size > 0, 'Missing embedded translations on ' + route);
  return {
    rendered: { text, searchLabels },
    keys,
    translations: bytes(props.join('')),
    html: bytes(html),
  };
}
