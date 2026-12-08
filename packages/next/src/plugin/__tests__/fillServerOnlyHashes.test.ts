import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillServerOnlyHashes } from '../fillServerOnlyHashes';
import { SERVER_ONLY_HASHES_PLACEHOLDER } from '../../provider/serverOnlyHashesPlaceholder';

const SERVER = '1111111111111111';
const OTHER_SERVER = '0000000000000000';
const SHARED = '2222222222222222';
const MESSAGE = '3333333333333333';

const PROVIDER = 'server/chunks/provider.js';
const provider = (placeholder: string) =>
  `let a=/x/.exec("${placeholder}"),b='${placeholder}';`;
const filled = (...hashes: string[]) =>
  provider(`__gt_next_server_only_hashes_q7Zk2W__[${hashes.join(',')}]`);

const MAPPED = 'server/chunks/mapped.js';
const sourceMap = (mappings: string) =>
  JSON.stringify({
    version: 3,
    sources: ['mapped.tsx'],
    names: [],
    mappings,
  });

let distDir: string;

function write(file: string, code: string) {
  const target = path.join(distDir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, code);
}

const read = (file: string) =>
  fs.readFileSync(path.join(distDir, file), 'utf8');

describe('fillServerOnlyHashes', () => {
  beforeEach(() => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-next-split-'));
    write(PROVIDER, provider(SERVER_ONLY_HASHES_PLACEHOLDER));
    write(
      'server/app/page.js',
      `e(T,{children:"Server",_hash:"${SERVER}"});e(T,{_hash:"${SHARED}"});msg({$_hash:"${MESSAGE}"})\`Sent to a client\``
    );
    write('static/chunks/app/page-0a1b.js', `e(T,{_hash:"${SHARED}"})`);
  });
  afterEach(() => {
    fs.rmSync(distDir, { recursive: true, force: true });
  });

  it('writes the <T> hashes that only server files hold into every placeholder', () => {
    fillServerOnlyHashes(distDir);
    expect(read(PROVIDER)).toBe(filled(SERVER));
  });

  it('reads .mjs and .cjs server files', () => {
    write('server/chunks/x.mjs', `e(T,{_hash:"${OTHER_SERVER}"})`);
    write('server/chunks/x.cjs', `e(T,{_hash:"${MESSAGE}"})`);
    fillServerOnlyHashes(distDir);
    expect(read(PROVIDER)).toBe(filled(OTHER_SERVER, SERVER, MESSAGE));
  });

  it('fills a placeholder an earlier build filled, and writes no file whose content stays', () => {
    fillServerOnlyHashes(distDir);
    const page = path.join(distDir, 'server/app/page.js');
    const untouched = new Date(0);
    fs.utimesSync(page, untouched, untouched);
    fs.utimesSync(path.join(distDir, PROVIDER), untouched, untouched);

    fillServerOnlyHashes(distDir);
    expect(read(PROVIDER)).toBe(filled(SERVER));
    expect(fs.statSync(page).mtime).toEqual(untouched);
    expect(fs.statSync(path.join(distDir, PROVIDER)).mtime).toEqual(untouched);

    write('server/app/other/page.js', `e(T,{_hash:"${OTHER_SERVER}"})`);
    write('static/chunks/1.js', `e(T,{_hash:"${SERVER}"})`);
    fillServerOnlyHashes(distDir);
    expect(read(PROVIDER)).toBe(filled(OTHER_SERVER));
  });

  it('moves what follows the placeholder in the source map beside a file, when filled and filled again', () => {
    write(MAPPED, `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()`);
    // a() at column 0 and b() at column 45, from columns 0 and 10 of line 1
    write(`${MAPPED}.map`, sourceMap('AAAA,6CAAU'));
    fillServerOnlyHashes(distDir);
    // b() 16 columns later
    expect(read(`${MAPPED}.map`)).toBe(sourceMap('AAAA,6DAAU'));

    write('server/app/other/page.js', `e(T,{_hash:"${OTHER_SERVER}"})`);
    fillServerOnlyHashes(distDir);
    // b() 33 columns later
    expect(read(`${MAPPED}.map`)).toBe(sourceMap('AAAA,8EAAU'));
  });

  it.each([
    ['a custom file name', 'mapped.js.symbols.map', 'mapped.js.symbols.map'],
    ['a percent-encoded name', '%5Bmapped%5D.js.map', '[mapped].js.map'],
    ['another directory', '../maps/mapped.js.map', 'server/maps/mapped.js.map'],
    ['a query', 'mapped.js.symbols.map?v=0a1b', 'mapped.js.symbols.map'],
    [
      'an http URL',
      'https://example.com/mapped.js.symbols.map',
      'mapped.js.map',
    ],
  ])(
    'moves the source map the last sourceMappingURL comment names, in %s',
    (_name, url, mapFile) => {
      const mapPath = mapFile.includes('/')
        ? mapFile
        : `server/chunks/${mapFile}`;
      write(
        MAPPED,
        `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()\n//# sourceMappingURL=other.js.map\n//# sourceMappingURL=${url}`
      );
      write(mapPath, sourceMap('AAAA,6CAAU'));
      write('server/chunks/other.js.map', sourceMap('AAAA,6CAAU'));
      fillServerOnlyHashes(distDir);
      expect(read(mapPath)).toBe(sourceMap('AAAA,6DAAU'));
      expect(read('server/chunks/other.js.map')).toBe(sourceMap('AAAA,6CAAU'));
    }
  );

  it('leaves alone a sourceMappingURL comment that code after it holds', () => {
    const code = `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b(String.raw\`\n//# sourceMappingURL=data:application/json;base64,e30=\n//# sourceMappingURL=mapped.js.symbols.map\n\`)`;
    write(MAPPED, code);
    write('server/chunks/mapped.js.symbols.map', sourceMap('AAAA,6CAAU'));
    write(`${MAPPED}.map`, sourceMap('AAAA,6CAAU'));
    fillServerOnlyHashes(distDir);
    expect(read(MAPPED)).toBe(
      code.replace(
        SERVER_ONLY_HASHES_PLACEHOLDER,
        `__gt_next_server_only_hashes_q7Zk2W__[${SERVER}]`
      )
    );
    expect(read('server/chunks/mapped.js.symbols.map')).toBe(
      sourceMap('AAAA,6CAAU')
    );
    expect(read(`${MAPPED}.map`)).toBe(sourceMap('AAAA,6DAAU'));
  });

  it('moves an inline source map, and writes it back into its comment', () => {
    const inline = (map: string) =>
      `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${Buffer.from(map).toString('base64')}`;
    write(
      MAPPED,
      `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()\n${inline(sourceMap('AAAA,6CAAU'))}`
    );
    fillServerOnlyHashes(distDir);
    expect(read(MAPPED)).toBe(
      `a("__gt_next_server_only_hashes_q7Zk2W__[${SERVER}]");b()\n${inline(sourceMap('AAAA,6DAAU'))}`
    );
  });

  it.each([
    ['outside the build', '../../../outside.js.map'],
    ['at a data URL that is not base64', 'data:application/json,%7B%7D'],
  ])('leaves alone a source map a comment names %s', (_name, url) => {
    write(
      MAPPED,
      `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()\n//# sourceMappingURL=${url}`
    );
    write(`${MAPPED}.map`, sourceMap('AAAA,6CAAU'));
    fillServerOnlyHashes(distDir);
    expect(read(`${MAPPED}.map`)).toBe(sourceMap('AAAA,6CAAU'));
  });

  it.each([
    ['version 2', { version: 2, sources: [], mappings: 'AAAA,6CAAU' }],
    [
      'with a section that is an index map',
      {
        version: 3,
        sections: [
          { offset: { line: 0, column: 0 }, map: { version: 3, sections: [] } },
        ],
      },
    ],
  ])('leaves a source map %s alone', (_name, map) => {
    write(MAPPED, `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()`);
    write(`${MAPPED}.map`, JSON.stringify(map));
    fillServerOnlyHashes(distDir);
    expect(read(MAPPED)).toBe(
      `a("__gt_next_server_only_hashes_q7Zk2W__[${SERVER}]");b()`
    );
    expect(read(`${MAPPED}.map`)).toBe(JSON.stringify(map));
  });

  it.each([
    [
      'inline',
      `\n//# sourceMappingURL=data:application/json;base64,${Buffer.from('{').toString('base64')}`,
    ],
    ['in a file', ''],
  ])(
    'fills the code and warns, leaving an unreadable source map %s alone',
    (_name, comment) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      write(MAPPED, `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()${comment}`);
      write(`${MAPPED}.map`, '{');
      fillServerOnlyHashes(distDir);
      expect(read(MAPPED)).toBe(
        `a("__gt_next_server_only_hashes_q7Zk2W__[${SERVER}]");b()${comment}`
      );
      expect(read(`${MAPPED}.map`)).toBe('{');
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain(
        path.join(distDir, comment ? MAPPED : `${MAPPED}.map`)
      );
      warn.mockRestore();
    }
  );

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'fills the code and warns, leaving a source map it cannot read alone',
    () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      write(MAPPED, `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()`);
      write(`${MAPPED}.map`, '{}');
      fs.chmodSync(path.join(distDir, `${MAPPED}.map`), 0o000);
      fillServerOnlyHashes(distDir);
      expect(read(MAPPED)).toBe(
        `a("__gt_next_server_only_hashes_q7Zk2W__[${SERVER}]");b()`
      );
      expect(warn).toHaveBeenCalledOnce();
      fs.chmodSync(path.join(distDir, `${MAPPED}.map`), 0o644);
      warn.mockRestore();
    }
  );

  it.each([
    [
      'wrapped in eval',
      'static/chunks/eval.js',
      `eval("e(T,{_hash: \\"${SERVER}\\"})")`,
    ],
    ['outside static/chunks', 'static/other/x.js', `e(T,{_hash:"${SERVER}"})`],
    ['in a .mjs chunk', 'static/chunks/x.mjs', `e(T,{_hash:"${SERVER}"})`],
    ['in a .cjs chunk', 'static/chunks/x.cjs', `e(T,{_hash:"${SERVER}"})`],
    [
      'when a client <T> hashes at runtime',
      'static/chunks/derive.js',
      `e(T,{children:e(Derive,{children:f()}),_hash:null})`,
    ],
  ])(
    'leaves out a hash a client file holds %s',
    (_name, clientFile, clientCode) => {
      write(clientFile, clientCode);
      fillServerOnlyHashes(distDir);
      expect(read(PROVIDER)).toBe(filled());
    }
  );

  it('lists no hash when the build wrote no client file', () => {
    write(PROVIDER, filled(SERVER));
    fs.rmSync(path.join(distDir, 'static'), { recursive: true });
    fillServerOnlyHashes(distDir);
    expect(read(PROVIDER)).toBe(filled());
  });

  it('does nothing when there is no build', () => {
    fs.rmSync(distDir, { recursive: true });
    expect(() => fillServerOnlyHashes(distDir)).not.toThrow();
  });
});
