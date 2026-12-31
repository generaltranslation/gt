import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PackBuilder } from '../packs.js';

let root: string;
let directory: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(tmpdir(), 'gt-blood-packs-'));
  directory = path.join(root, 'resources');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function read(locale: string, feature: string) {
  return fs.readFileSync(path.join(directory, locale, feature + '.gtpack'));
}

describe('Blood translation packs', () => {
  it('indexes each locale and feature independently by UTF-8 offsets, including empty and repeated leaves', () => {
    const b = new PackBuilder(directory);
    const home = b.feature('home');
    const help = b.feature('help');
    expect(b.feature('home')).toBe(home);
    expect(b.add(home, 'es', '¡Hola!')).toBe(0);
    expect(b.add(home, 'ja', '東京')).toBe(0);
    expect(b.add(help, 'es', 'Ayuda')).toBe(0);
    expect(b.add(home, 'ja', '')).toBe(1);
    expect(b.add(home, 'ja', '東京')).toBe(2);
    expect(b.add(home, 'ja', '💡')).toBe(3);
    b.write(false);

    const pack = read('ja', 'home');
    expect(pack.toString('ascii', 0, 4)).toBe('GTB1');
    expect(pack.readUInt32LE(20)).toBe(4);
    expect([24, 28, 32, 36].map((i) => pack.readUInt32LE(i))).toEqual([
      6, 6, 12, 16,
    ]);
    expect(pack.toString('utf8', 40)).toBe('東京東京💡');
    expect(read('es', 'home').toString('utf8', 28)).toBe('¡Hola!');
    expect(read('es', 'help').toString('utf8', 28)).toBe('Ayuda');
    expect(fs.readdirSync(path.join(directory, 'ja'))).toEqual(['home.gtpack']);
    const code = b.output();
    expect(code).not.toMatch(/東京|¡Hola!|Ayuda|💡/);
    expect(code).toContain('resources/ja/home.gtpack');
    expect(code).not.toContain('resources/ja/help.gtpack');
    expect(code).toContain(createHash('sha256').update(pack).digest('hex'));
  });

  it('binds identical payloads to their own locale and feature and updates only changed files', () => {
    const b = new PackBuilder(directory);
    const home = b.feature('home');
    b.add(home, 'es', 'OK');
    b.add(home, 'fr', 'OK');
    b.add(b.feature('help'), 'es', 'OK');
    const first = b.output();
    b.write(false);
    const original = read('es', 'home');
    expect(original.equals(read('fr', 'home'))).toBe(false);
    expect(original.equals(read('es', 'help'))).toBe(false);
    b.write(true);

    const fr = path.join(directory, 'fr/home.gtpack');
    const inode = fs.statSync(fr).ino;
    b.add(home, 'es', 'Otra');
    expect(b.output()).not.toBe(first);
    expect(() => b.write(true)).toThrow(/home.gtpack is out of date/);
    expect(read('es', 'home')).toEqual(original);
    b.write(false);
    expect(read('es', 'home').toString('utf8', 32)).toBe('OKOtra');
    expect(fs.statSync(fr).ino).toBe(inode);
    b.write(true);
    expect(fs.readdirSync(path.join(directory, 'es')).sort()).toEqual([
      'help.gtpack',
      'home.gtpack',
    ]);
  });

  it('makes no changes in check mode and preflights all files before replacing any', () => {
    const b = new PackBuilder(directory);
    b.add(b.feature('home'), 'es', 'A');
    b.add(b.feature('help'), 'es', 'B');
    expect(() => b.write(true)).toThrow(/home.gtpack is out of date/);
    expect(fs.readdirSync(root)).toEqual([]);
    fs.mkdirSync(path.join(directory, 'es'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'es/help.gtpack'), 'handwritten');
    expect(() => b.write(false)).toThrow(/Refusing.*help.gtpack/);
    expect(fs.readdirSync(path.join(directory, 'es'))).toEqual(['help.gtpack']);
    expect(read('es', 'help').toString()).toBe('handwritten');
  });

  it('quotes generated literals, isolates path segments and rejects ambiguous filenames', () => {
    const b = new PackBuilder(directory);
    const slot = b.feature('../$name');
    b.add(slot, 'en', 'Hello');
    expect(b.output()).toContain('"../$$name"');
    expect(b.output()).toContain('..%2F%24name.gtpack');
    expect(() => b.add(slot, 'en', '\ud800')).toThrow(/surrogate/);
    b.add(slot, 'EN', 'Hello again');
    expect(() => b.write(false)).toThrow(/Conflicting/);
    expect(fs.readdirSync(root)).toEqual([]);

    const unsafe = new PackBuilder(directory);
    unsafe.add(unsafe.feature('home'), '..', 'Hello');
    expect(() => unsafe.write(false)).toThrow(/path component/);
    expect(fs.readdirSync(root)).toEqual([]);
  });
});
