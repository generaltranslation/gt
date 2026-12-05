import { parse } from 'parse5';

export function elements(html) {
  const found = [];
  const visit = (node) => {
    if (node.attrs) found.push(node);
    for (const child of node.childNodes ?? []) visit(child);
  };
  visit(parse(html));
  return found;
}

export function documentLang(html) {
  const root = elements(html).find((element) => element.nodeName === 'html');
  return root && attribute(root, 'lang');
}

export function attribute(element, name) {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

const NOT_RENDERED = new Set(['script', 'style', 'template']);

export function textContent(node) {
  if (node.nodeName === '#text') return node.value;
  if (NOT_RENDERED.has(node.nodeName)) return '';
  return (node.childNodes ?? []).map(textContent).join('');
}
