import { posix } from 'node:path';

const PROP_ORDER = ['name', 'count', 'tier', 'amount', 'dueAt'];
const PROP_TYPES = {
  name: 'string',
  count: 'number',
  tier: 'Tier',
  amount: 'number',
  dueAt: 'number',
};

export function orderProps(props) {
  return PROP_ORDER.filter((prop) => props.has(prop));
}

export function importPath(fromFile, toFile) {
  const relative = posix.relative(
    posix.dirname(fromFile),
    toFile.replace(/\.tsx?$/, '')
  );
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function literal(value) {
  return typeof value === 'number' ? String(value) : `'${value}'`;
}

function jsxAttribute(prop, value) {
  return typeof value === 'number'
    ? `${prop}={${value}}`
    : `${prop}='${value}'`;
}

export function childUsage({ component, values }) {
  const attributes = component.props.map((prop) =>
    jsxAttribute(prop, values[prop])
  );
  return attributes.length === 0
    ? `<${component.name} />`
    : `<${component.name} ${attributes.join(' ')} />`;
}

function importLine(names, source, typeOnly = false) {
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  return `import ${typeOnly ? 'type ' : ''}{ ${sorted.join(', ')} } from '${source}';`;
}

function indent(lines, depth) {
  const pad = ' '.repeat(depth);
  return lines.map((line) => (line === '' ? line : `${pad}${line}`));
}

export function renderModule({
  file,
  client,
  functionName,
  isDefault = false,
  props = [],
  constants = null,
  blocks,
  wrapper = ['<section>', '</section>'],
  rawImports = [],
  gtNames = [],
  serverNames = [],
  prelude = [],
  moduleLines = [],
}) {
  const entries = blocks
    .filter((block) => block.entry)
    .map((block) => block.entry);
  const needs = new Set(entries.flatMap((entry) => entry.needs));
  const usesT = entries.some((entry) => entry.usesT);
  const usesM = entries.some((entry) => entry.usesM);
  const gtImports = new Set([
    ...gtNames,
    ...entries.flatMap((entry) => entry.imports),
  ]);
  const serverImports = new Set(serverNames);
  if (client) {
    if (usesT) gtImports.add('useGT');
    if (usesM) gtImports.add('useMessages');
  } else {
    if (usesT) serverImports.add('getGT');
    if (usesM) serverImports.add('getMessages');
  }

  const imports = [...rawImports];
  if (gtImports.size > 0) imports.push(importLine(gtImports, 'gt-next'));
  if (serverImports.size > 0) {
    imports.push(importLine(serverImports, 'gt-next/server'));
  }
  const catalogs = [
    ...new Set(entries.filter((entry) => entry.catalog).map((e) => e.catalog)),
  ];
  for (const catalog of catalogs) {
    imports.push(
      importLine([catalog.exportName], importPath(file, catalog.file))
    );
  }
  const children = blocks
    .filter((block) => block.child)
    .map((block) => block.child.component);
  for (const child of new Set(children)) {
    imports.push(importLine([child.name], importPath(file, child.file)));
  }
  const declaredProps = constants ? [] : props;
  const typedTier = constants ? needs.has('tier') : props.includes('tier');
  if (typedTier) {
    imports.push(
      importLine(['Tier'], importPath(file, 'components/types.ts'), true)
    );
  }

  const statements = [...prelude];
  if (usesT)
    statements.push(client ? 'const t = useGT();' : 'const t = await getGT();');
  if (usesM) {
    statements.push(
      client ? 'const m = useMessages();' : 'const m = await getMessages();'
    );
  }
  if (constants) {
    for (const prop of orderProps(needs)) {
      const cast = prop === 'tier' ? ' as Tier' : '';
      statements.push(`const ${prop} = ${literal(constants[prop])}${cast};`);
    }
  }
  if (needs.has('dueAt')) statements.push('const dueDate = new Date(dueAt);');

  const body = blocks.flatMap((block) => {
    if (block.entry) return block.entry.lines;
    if (block.child) return [childUsage(block.child)];
    return block.lines;
  });

  const propsType = `${functionName}Props`;
  const signatureArgs =
    declaredProps.length === 0
      ? ''
      : `{ ${declaredProps.join(', ')} }: ${propsType}`;
  const keyword = `${isDefault ? 'export default' : 'export'} ${client ? '' : 'async '}function`;

  const out = [];
  if (client) out.push(`'use client';`, '');
  out.push(...imports, '');
  out.push(...moduleLines);
  if (moduleLines.length > 0) out.push('');
  if (declaredProps.length > 0) {
    out.push(`type ${propsType} = {`);
    for (const prop of declaredProps)
      out.push(`  ${prop}: ${PROP_TYPES[prop]};`);
    out.push('};', '');
  }
  out.push(`${keyword} ${functionName}(${signatureArgs}) {`);
  out.push(...indent(statements, 2));
  if (statements.length > 0) out.push('');
  out.push('  return (');
  out.push(`    ${wrapper[0]}`);
  out.push(...indent(body, 6));
  out.push(`    ${wrapper[1]}`);
  out.push('  );', '}', '');
  return out.join('\n');
}

export function renderCatalog(catalog) {
  return [
    `import { msg } from 'gt-next';`,
    '',
    `export const ${catalog.exportName} = {`,
    ...catalog.entries.map((entry) => `  ${entry.key}: ${entry.code},`),
    '};',
    '',
  ].join('\n');
}
