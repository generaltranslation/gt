import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { literal } from './render.js';

const magic = 'GTB1';
type Feature = { name: string; locales: Map<string, string[]> };
type Pack = { locale: string; file: string; bytes: Buffer; version: string };

function segment(name: string) {
  if (!name || name === '.' || name === '..')
    throw new Error(`Invalid Blood pack path component "${name}"`);
  return encodeURIComponent(name);
}

function encode(name: string, locale: string, texts: string[]): Buffer {
  // The identity distinguishes packs with identical text in different features or locales.
  const identity = createHash('sha256')
    .update(JSON.stringify([locale, name]))
    .digest();
  const start = 24 + texts.length * 4;
  const size = texts.reduce((n, s) => n + Buffer.byteLength(s), 0);
  if (size > 0xffffffff)
    throw new Error(`Blood pack "${name}" for ${locale} exceeds 4 GiB`);
  const bytes = Buffer.alloc(start + size);
  bytes.write(magic, 0);
  identity.copy(bytes, 4, 0, 16);
  bytes.writeUInt32LE(texts.length, 20);
  let end = 0;
  for (const [i, text] of texts.entries()) {
    end += bytes.write(text, start + end);
    bytes.writeUInt32LE(end, 24 + 4 * i);
  }
  return bytes;
}

function needsWrite({ file, bytes }: Pack, check: boolean): boolean {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat) {
    if (!stat.isFile()) throw new Error(`Expected a regular file at ${file}`);
    const previous = fs.readFileSync(file);
    if (bytes.equals(previous)) return false;
    if (previous.toString('latin1', 0, 4) !== magic)
      throw new Error(`Refusing to overwrite an unrelated file at ${file}`);
  }
  if (check) throw new Error(`${file} is out of date. Run gt blood`);
  return true;
}

function writePack({ file, bytes }: Pack) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export class PackBuilder {
  private readonly directory: string;
  private readonly indexes = new Map<string, number>();
  private readonly features: Feature[] = [];
  private encoded?: Pack[][];

  constructor(directory: string) {
    this.directory = path.relative(process.cwd(), path.resolve(directory));
  }

  feature(name: string): number {
    const known = this.indexes.get(name);
    if (known !== undefined) return known;
    const index = this.features.length;
    if (index >= 65536)
      throw new Error('Blood supports at most 65536 pack features');
    this.indexes.set(name, index);
    this.features.push({ name, locales: new Map() });
    this.encoded = undefined;
    return index;
  }

  // Never deduplicate by translated text: equivalent message structures share generated code.
  add(feature: number, locale: string, text: string): number {
    if (/[\ud800-\udfff]/u.test(text))
      throw new Error(`Invalid Unicode surrogate in Blood pack for ${locale}`);
    // feature() returns the index it assigned in this.features.
    const { locales } = this.features[feature]!;
    let texts = locales.get(locale);
    if (!texts) {
      texts = [];
      locales.set(locale, texts);
    }
    this.encoded = undefined;
    return texts.push(text) - 1;
  }

  private packs(): Pack[][] {
    if (this.encoded) return this.encoded;
    const files = new Set<string>();
    this.encoded = this.features.map(({ name, locales }) =>
      Array.from(locales, ([locale, texts]) => {
        const file = path
          .join(this.directory, segment(locale), segment(name) + '.gtpack')
          .split(path.sep)
          .join('/');
        const key = file.toLowerCase();
        if (files.has(key))
          throw new Error(`Conflicting Blood pack paths at ${file}`);
        files.add(key);
        const bytes = encode(name, locale, texts);
        const version = createHash('sha256').update(bytes).digest('hex');
        return { file, bytes, version, locale };
      })
    );
    return this.encoded;
  }

  output(): string {
    const packs = this.packs();
    function byLocale(
      items: Pack[],
      arm: (pack: Pack) => string,
      fallback: string
    ) {
      const cases = items.map(
        (pack) => `            ${literal(pack.locale)} => ${arm(pack)},`
      );
      return [
        'match t.locale {',
        ...cases,
        `            _ => ${fallback}`,
        '        }',
      ].join('\n');
    }
    const method = (
      signature: string,
      arm: (items: Pack[], index: number) => string,
      fallback: string
    ) => {
      // packs() maps this.features in order.
      const cases = packs.map(
        (items, i) =>
          `        ${literal(this.features[i]!.name)} => ${arm(items, i)},`
      );
      return [
        `pub fn Catalog.${signature} {`,
        '    match feature {',
        ...cases,
        `        _ => ${fallback}`,
        '    }',
        '}',
      ].join('\n');
    };
    return [
      method(
        'pack_path(t: Catalog, feature: str) -> str',
        (items) => byLocale(items, ({ file }) => literal(file), '""'),
        '""'
      ),
      method(
        'load(mut t: Catalog, feature: str, bytes: [u8]) -> bool',
        (items, i) =>
          byLocale(
            items,
            ({ version }) => `t.packs.load(${i}, bytes, ${literal(version)})`,
            'false'
          ),
        'false'
      ),
      method(
        'has_pack(t: Catalog, feature: str) -> bool',
        (_, i) => `t.packs.has(${i})`,
        'false'
      ),
    ].join('\n\n');
  }

  write(check: boolean): void {
    const changed = this.packs()
      .flat()
      .filter((pack) => needsWrite(pack, check));
    for (const pack of changed) writePack(pack);
  }
}
