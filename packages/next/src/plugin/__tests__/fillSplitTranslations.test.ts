import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePageId, fillSplitTranslations } from '../fillSplitTranslations';
import pageIdEncodings from './pageIdEncodings.json';
import {
  PAGE_HASHES_PLACEHOLDER,
  PAGE_ID_PREFIX,
  SERVER_ONLY_HASHES_PLACEHOLDER,
} from '../../provider/splitTranslationsPlaceholders';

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

const pageSegments = () => ({
  appDir: path.join(distDir, 'project/app'),
  pageExtensions: ['tsx', 'ts', 'jsx', 'js'],
});

describe('fillSplitTranslations', () => {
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
    fillSplitTranslations(distDir, undefined);
    expect(read(PROVIDER)).toBe(filled(SERVER));
  });

  it('reads .mjs and .cjs server files', () => {
    write('server/chunks/x.mjs', `e(T,{_hash:"${OTHER_SERVER}"})`);
    write('server/chunks/x.cjs', 'e(T,{_hash:"5555555555555555"})');
    fillSplitTranslations(distDir, undefined);
    expect(read(PROVIDER)).toBe(
      filled(OTHER_SERVER, SERVER, '5555555555555555')
    );
  });

  it('fills a placeholder an earlier build filled, and writes no file whose content stays', () => {
    fillSplitTranslations(distDir, undefined);
    const page = path.join(distDir, 'server/app/page.js');
    const untouched = new Date(0);
    fs.utimesSync(page, untouched, untouched);
    fs.utimesSync(path.join(distDir, PROVIDER), untouched, untouched);

    fillSplitTranslations(distDir, undefined);
    expect(read(PROVIDER)).toBe(filled(SERVER));
    expect(fs.statSync(page).mtime).toEqual(untouched);
    expect(fs.statSync(path.join(distDir, PROVIDER)).mtime).toEqual(untouched);

    write('server/app/other/page.js', `e(T,{_hash:"${OTHER_SERVER}"})`);
    write('static/chunks/1.js', `e(T,{_hash:"${SERVER}"})`);
    fillSplitTranslations(distDir, undefined);
    expect(read(PROVIDER)).toBe(filled(OTHER_SERVER));
  });

  it('moves what follows the placeholder in the source map beside a file, when filled and filled again', () => {
    write(MAPPED, `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b()`);
    // a() at column 0 and b() at column 45, from columns 0 and 10 of line 1
    write(`${MAPPED}.map`, sourceMap('AAAA,6CAAU'));
    fillSplitTranslations(distDir, undefined);
    // b() 16 columns later
    expect(read(`${MAPPED}.map`)).toBe(sourceMap('AAAA,6DAAU'));

    write('server/app/other/page.js', `e(T,{_hash:"${OTHER_SERVER}"})`);
    fillSplitTranslations(distDir, undefined);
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
      fillSplitTranslations(distDir, undefined);
      expect(read(mapPath)).toBe(sourceMap('AAAA,6DAAU'));
      expect(read('server/chunks/other.js.map')).toBe(sourceMap('AAAA,6CAAU'));
    }
  );

  it('leaves alone a sourceMappingURL comment that code after it holds', () => {
    const code = `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b(String.raw\`\n//# sourceMappingURL=data:application/json;base64,e30=\n//# sourceMappingURL=mapped.js.symbols.map\n\`)`;
    write(MAPPED, code);
    write('server/chunks/mapped.js.symbols.map', sourceMap('AAAA,6CAAU'));
    write(`${MAPPED}.map`, sourceMap('AAAA,6CAAU'));
    fillSplitTranslations(distDir, undefined);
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
    fillSplitTranslations(distDir, undefined);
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
    fillSplitTranslations(distDir, undefined);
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
    fillSplitTranslations(distDir, undefined);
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
      fillSplitTranslations(distDir, undefined);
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
      fillSplitTranslations(distDir, undefined);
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
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      write(clientFile, clientCode);
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled());
      warn.mockRestore();
    }
  );

  describe('t templates', () => {
    const SAVE = '4444444444444444';
    const serverTemplate = (template: string) =>
      write('server/chunks/t.js', `n(i({$_hash:"${SAVE}",$_t:1})${template})`);

    it.each([
      ['a template', '`Save`'],
      ['a template with holes', '`Hello ${a}, ${b}`'],
      ['escapes', '`It\\`s \\${x}`'],
    ])(
      'lists the hash of %s that only server files hold',
      (_name, template) => {
        serverTemplate(template);
        fillSplitTranslations(distDir, undefined);
        expect(read(PROVIDER)).toBe(filled(SERVER, SAVE));
      }
    );

    it('lists no hash when a client <T> hashes at runtime, and warns which file holds it', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      serverTemplate('`Save`');
      write('static/chunks/derive.js', 'e(T,{children:f(),_hash:null})');
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled());
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain('static/chunks/derive.js');
      warn.mockRestore();
    });

    it('lists a hash whose text a client file holds only in a template hashed differently', () => {
      serverTemplate('`Save`');
      write(
        'static/chunks/x.js',
        'e({context:"menu",$_hash:"5555555555555555",$_t:1})`Save`'
      );
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled(SERVER, SAVE));
    });

    it.each([
      [
        'a client file holds its hash',
        'static/chunks/x.js',
        `e({$_hash:"${SAVE}"})\`Save\``,
      ],
      [
        'a client template without a hash has its text',
        'static/chunks/x.js',
        'r.t`Save`',
      ],
      [
        'a server template without a hash has its text',
        'server/chunks/msg.js',
        'p(msg`Save`)',
      ],
      [
        'an unhashed template follows another template',
        'static/chunks/x.js',
        'a`x${b}y`;r.t`Save`',
      ],
      [
        'a client template can derive its text',
        'static/chunks/x.js',
        'r.t`${d(s)}ave`',
      ],
      [
        'a client template with a tag in any script can derive its text',
        'static/chunks/x.js',
        'p.译`Sa${d(s)}`',
      ],
      [
        'a client template after a comment can derive its text',
        'static/chunks/x.js',
        'r.t/*! c */`Sa${d(s)}`',
      ],
      [
        'a client string has its text after a template whose escapes leave it no text',
        'static/chunks/x.js',
        'String.raw`\\u{110000}`;m(o("Save"))',
      ],
      ['a client string has its text', 'static/chunks/x.js', 'm(o("Save"))'],
      [
        'a server msg call has its text',
        'server/chunks/msg.js',
        'p(msg("Save"))',
      ],
      [
        'a client string spells its text with escapes',
        'static/chunks/x.js',
        "m(o('\\u0053a\\x76e'))",
      ],
      [
        'a server msg the compiler hashed has its hash',
        'server/chunks/msg.js',
        `p(o({$_hash:"${SAVE}"})\`Save\`)`,
      ],
    ])('leaves out a t hash when %s', (_name, file, code) => {
      serverTemplate('`Save`');
      write(file, code);
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled(SERVER));
    });

    it('lists a hash when a client template with values is not tagged', () => {
      serverTemplate('`Save`');
      write(
        'static/chunks/x.js',
        'function f(e){return`${e}`;a=`${e}`;b=`\\`${e}`}'
      );
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled(SERVER, SAVE));
    });

    it('lists the hash of a precomputed t that only server files hold', () => {
      write(
        'server/chunks/t.js',
        `t({$_hash:"${SAVE}",$_tree:["Hi ",["name"]]},{name})`
      );
      write('static/chunks/x.js', 'r.t`Hello ${x}`;q("Hi there")');
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled(SERVER, SAVE));
    });

    it('leaves out the hash of a precomputed t whose head a client template has', () => {
      write(
        'server/chunks/t.js',
        `t({$_hash:"${SAVE}",$_tree:["Hi ",["name"]]},{name})`
      );
      write('static/chunks/x.js', 'r.t`Hi ${x}`');
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled(SERVER));
    });

    it('leaves out the hash of a template with holes whose head a client template has', () => {
      serverTemplate('`Save ${a}`');
      write('static/chunks/x.js', 'r.t`Save ${n}!`');
      fillSplitTranslations(distDir, undefined);
      expect(read(PROVIDER)).toBe(filled(SERVER));
    });
  });

  it('lists no hash when the build wrote no client file', () => {
    write(PROVIDER, filled(SERVER));
    fs.rmSync(path.join(distDir, 'static'), { recursive: true });
    fillSplitTranslations(distDir, undefined);
    expect(read(PROVIDER)).toBe(filled());
  });

  it('does nothing when there is no build', () => {
    fs.rmSync(distDir, { recursive: true });
    expect(() => fillSplitTranslations(distDir, undefined)).not.toThrow();
  });
});

describe('fillSplitTranslations by page', () => {
  const ROOT = 'static/chunks/root.js';
  const LAYOUT_T = 'aaaaaaaaaaaaaaaa';
  const HOME = 'static/chunks/home.js';
  const HOME_T = 'bbbbbbbbbbbbbbbb';
  const ORDERS = 'static/chunks/orders.js';
  const ORDERS_T = 'cccccccccccccccc';
  const ORDERS_MESSAGE = 'dddddddddddddddd';
  const SHARED_T = 'eeeeeeeeeeeeeeee';
  const LAZY_T = 'ffffffffffffffff';
  const ORDERS_LAZY = 'static/chunks/orders-lazy.js';
  const ORDERS_LAZY_T = '1212121212121212';
  const ERROR = 'static/chunks/orders-error.js';
  const ERROR_T = '3434343434343434';
  const CART = 'static/chunks/cart.js';
  const CART_T = '5656565656565656';
  const CLIENT_PAGE = 'static/chunks/client-page.js';
  const CLIENT_PAGE_T = '7878787878787878';
  const PROJECT = '[project]/apps/web/';
  const PAGE_HASHES = 'server/chunks/ssr/runtime.js';
  const ORDERS_SERVER = 'server/chunks/ssr/orders.js';
  const pageHashes = (placeholder: string) =>
    `let p=/x/.exec('${placeholder}');`;
  const segment = (id: string, file = `apps/web/${id}`) =>
    `e(PlacedTranslations,{id:"${PAGE_ID_PREFIX}${id}",file:"${file}"});`;

  /**
   * Writes a route as Turbopack does: its client reference manifest, its
   * entry, and the trace of the server files the entry loads.
   */
  function writeRoute(
    route: string,
    entries: Record<string, string[]>,
    serverFiles: string[],
    project = PROJECT
  ) {
    const entry = `server/app${route}.js`;
    write(
      `server/app${route}_client-reference-manifest.js`,
      `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST[${JSON.stringify(route)}] = ${JSON.stringify(
        {
          clientModules: {},
          entryJSFiles: Object.fromEntries(
            Object.entries(entries).map(([entry, files]) => [
              project + entry,
              [ROOT, ...files],
            ])
          ),
        }
      )};`
    );
    write(entry, serverFiles.map((file) => `R.c("${file}")`).join('\n'));
    write(
      `${entry}.nft.json`,
      JSON.stringify({
        version: 1,
        files: [PAGE_HASHES, ...serverFiles].map((file) =>
          path.posix.relative(path.posix.dirname(entry), file)
        ),
      })
    );
  }

  beforeEach(() => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-next-split-'));
    write(PAGE_HASHES, pageHashes(PAGE_HASHES_PLACEHOLDER));
    write('server/chunks/ssr/home.js', segment('app/page'));
    write(ORDERS_SERVER, segment('app/orders/page'));
    write('server/chunks/ssr/cart.js', segment('app/%28shop%29/cart/page'));
    write(ROOT, `e(T,{_hash:"${LAYOUT_T}"})`);
    write(HOME, `e(T,{_hash:"${HOME_T}"})`);
    write(
      ORDERS,
      `e(T,{_hash:"${ORDERS_T}"});e(T,{_hash:"${SHARED_T}"});e(T,{_hash:"${LAZY_T}"});t({$_hash:"${ORDERS_MESSAGE}"});e(T,{_hash:"${LAYOUT_T}"})`
    );
    write(ORDERS_LAZY, `e(T,{_hash:"${ORDERS_LAZY_T}"})`);
    write('static/chunks/lazy.js', `e(T,{_hash:"${LAZY_T}"})`);
    write(
      'static/chunks/loader.js',
      'Promise.all(["static/chunks/orders-lazy.js"].map(load))'
    );
    write(ERROR, `e(T,{_hash:"${ERROR_T}"})`);
    write(CART, `e(T,{_hash:"${CART_T}"});e(T,{_hash:"${SHARED_T}"})`);
    write(CLIENT_PAGE, `e(T,{_hash:"${CLIENT_PAGE_T}"})`);
    writeRoute('/page', { 'app/layout': [], 'app/page': [HOME] }, [
      'server/chunks/ssr/home.js',
    ]);
    writeRoute(
      '/orders/page',
      {
        'app/layout': [],
        'app/orders/page': [ORDERS, ORDERS_LAZY],
        'app/orders/error': [ERROR],
      },
      [ORDERS_SERVER]
    );
    writeRoute(
      '/(shop)/cart/page',
      { 'app/layout': [], 'app/(shop)/cart/page': [CART] },
      ['server/chunks/ssr/cart.js']
    );
    writeRoute(
      '/client/page',
      { 'app/layout': [], 'app/client/page': [CLIENT_PAGE] },
      ['server/chunks/ssr/client.js']
    );
    write('server/chunks/ssr/client.js', '');
  });
  afterEach(() => {
    fs.rmSync(distDir, { recursive: true, force: true });
  });

  const placed = (...pages: [string, string[]][]) =>
    pageHashes(
      `__gt_next_page_hashes_q7Zk2W__[${pages
        .map(([id, hashes]) => `${id}:${hashes.join(',')}`)
        .join(';')}]`
    );

  const WITHOUT_ORDERS = placed(
    ['app/%28shop%29/cart/page', [CART_T]],
    ['app/page', [HOME_T]]
  );

  const expected = placed(
    ['app/%28shop%29/cart/page', [CART_T, SHARED_T]],
    ['app/orders/page', [ORDERS_T, SHARED_T]],
    ['app/page', [HOME_T]]
  );

  it('places with each wrapped page the <T> hashes its own entry loads, one two pages load with both', () => {
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(expected);
  });

  describe('t templates', () => {
    const SAVE = '4444444444444444';
    const NOTICE = '9999999999999999';
    const withOrdersSave = placed(
      ['app/%28shop%29/cart/page', [CART_T, SHARED_T]],
      ['app/orders/page', [SAVE, ORDERS_T, SHARED_T].sort()],
      ['app/page', [HOME_T]]
    );
    beforeEach(() => {
      write(
        ORDERS,
        `${read(ORDERS)};e({context:"x",$_hash:"${SAVE}",$_t:1})\`Save \${n}\``
      );
    });

    it('places with a wrapped page the t hashes only its own entry loads', () => {
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(withOrdersSave);
    });

    it('places no msg hash, which m() can render on any page', () => {
      write(ORDERS, `${read(ORDERS)};o({$_hash:"${SAVE}"})\`Save \${n}\``);
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(expected);
    });

    it.each([
      ['another page', HOME, 'r.t`Save ${n}`'],
      ['a server file', 'server/chunks/ssr/msg.js', 'p(msg`Save ${n}`)'],
    ])(
      'places no t hash whose text a template without a hash in %s has',
      (_name, file, code) => {
        write(
          file,
          `${fs.existsSync(path.join(distDir, file)) ? read(file) : ''};${code}`
        );
        fillSplitTranslations(distDir, pageSegments());
        expect(read(PAGE_HASHES)).toBe(expected);
      }
    );

    it.each([
      [[[CART, 'r.t`Save ${n}`']], expected],
      [
        [
          [HOME, `e({$_hash:"${NOTICE}",$_t:1})\`Notice\``],
          [ORDERS, 'o("Notice")'],
        ],
        withOrdersSave,
      ],
    ])(
      'places no t hash that a message hashed at runtime on another page can build',
      (edits, result) => {
        edits.forEach(([file, code]) => write(file, `${read(file)};${code}`));
        fillSplitTranslations(distDir, pageSegments());
        expect(read(PAGE_HASHES)).toBe(result);
      }
    );

    it('places no t hash on a page a static segment file may render with', () => {
      write(
        'project/app/orders/layout.tsx',
        "export const dynamic = 'force-static';"
      );
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
    });
  });

  it('moves the source map of a file with both placeholders on one line', () => {
    write(
      MAPPED,
      `a("${SERVER_ONLY_HASHES_PLACEHOLDER}");b("${PAGE_HASHES_PLACEHOLDER}");c();e(T,{_hash:"9999999999999999"})`
    );
    // a(), b() and c() at columns 0, 45 and 83, from columns 0, 10 and 20 of line 1
    write(`${MAPPED}.map`, sourceMap('AAAA,6CAAU,sCAAU'));
    fillSplitTranslations(distDir, pageSegments());
    // b() 16 columns later, after one hash, and c() 150, after the pages too
    expect(read(`${MAPPED}.map`)).toBe(sourceMap('AAAA,6DAAU,4KAAU'));
  });

  it.each([
    [
      'the pages a static segment file may render with',
      'project/app/cart/@stats/[[...rest]]/default.tsx',
      placed(['app/orders/page', [ORDERS_T]], ['app/page', [HOME_T]]),
    ],
    ['any page under a static root layout', 'project/app/layout.tsx', placed()],
  ])('places nothing with %s', (_name, file, result) => {
    write(file, "export const dynamic = 'force-static';");
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(result);
  });

  describe('with a layout below the root layout', () => {
    const ORDERS_LAYOUT = 'static/chunks/orders-layout.js';
    const ORDERS_LAYOUT_T = '9a9a9a9a9a9a9a9a';
    const ORDERS_CLIENT = 'static/chunks/orders-client.js';
    const ORDERS_CLIENT_T = 'abababababababab';
    const LAYOUT_SERVER = 'server/chunks/ssr/orders-layout.js';
    // ORDERS_T is also in the layout's chunk, which then loads without a seed.
    const WITHOUT_ORDERS_LAYOUT = placed(
      ['app/%28shop%29/cart/page', [CART_T, SHARED_T]],
      ['app/orders/page', [SHARED_T]],
      ['app/page', [HOME_T]]
    );

    beforeEach(() => {
      write(
        ORDERS_LAYOUT,
        `e(T,{_hash:"${ORDERS_LAYOUT_T}"});e(T,{_hash:"${ORDERS_T}"})`
      );
      write(ORDERS_CLIENT, `e(T,{_hash:"${ORDERS_CLIENT_T}"})`);
      write(LAYOUT_SERVER, segment('app/orders/layout'));
      writeRoute(
        '/orders/page',
        {
          'app/layout': [],
          'app/orders/layout': [ORDERS_LAYOUT],
          'app/orders/page': [ORDERS, ORDERS_LAZY],
          'app/orders/error': [ERROR],
        },
        [ORDERS_SERVER, LAYOUT_SERVER]
      );
      // a page of the layout that the SWC plugin did not wrap
      writeRoute(
        '/orders/client/page',
        {
          'app/layout': [],
          'app/orders/layout': [ORDERS_LAYOUT],
          'app/orders/client/page': [ORDERS_CLIENT],
        },
        [LAYOUT_SERVER]
      );
    });

    it('places with a wrapped layout what its entry, its error file and a page that is not wrapped load, and not again with the page below it', () => {
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(
        placed(
          ['app/%28shop%29/cart/page', [CART_T, SHARED_T]],
          [
            'app/orders/layout',
            [ERROR_T, ORDERS_LAYOUT_T, ORDERS_CLIENT_T, ORDERS_T],
          ],
          ['app/orders/page', [SHARED_T]],
          ['app/page', [HOME_T]]
        )
      );
    });

    it('places nothing with a layout a route renders without its PlacedTranslations', () => {
      writeRoute(
        '/orders/client/page',
        {
          'app/layout': [],
          'app/orders/layout': [ORDERS_LAYOUT],
          'app/orders/client/page': [ORDERS_CLIENT],
        },
        []
      );
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS_LAYOUT);
    });

    it("leaves the default file of a slot to the root, and gives the slot's error file to the layout above the slot", () => {
      const PANEL_SERVER = 'server/chunks/ssr/panel-layout.js';
      const [PANEL_LAYOUT_T, PANEL_DEFAULT_T, PANEL_ERROR_T] = [
        '1a1a1a1a1a1a1a1a',
        '2b2b2b2b2b2b2b2b',
        '3c3c3c3c3c3c3c3c',
      ];
      write(PANEL_SERVER, segment('app/orders/%40panel/layout'));
      write(
        'static/chunks/panel-layout.js',
        `e(T,{_hash:"${PANEL_LAYOUT_T}"})`
      );
      write(
        'static/chunks/panel-default.js',
        `e(T,{_hash:"${PANEL_DEFAULT_T}"})`
      );
      write('static/chunks/panel-error.js', `e(T,{_hash:"${PANEL_ERROR_T}"})`);
      writeRoute(
        '/orders/page',
        {
          'app/layout': [],
          'app/orders/layout': [ORDERS_LAYOUT],
          'app/orders/page': [ORDERS, ORDERS_LAZY],
          'app/orders/error': [ERROR],
          'app/orders/@panel/layout': ['static/chunks/panel-layout.js'],
          'app/orders/@panel/default': ['static/chunks/panel-default.js'],
          'app/orders/@panel/error': ['static/chunks/panel-error.js'],
        },
        [ORDERS_SERVER, LAYOUT_SERVER, PANEL_SERVER]
      );
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(
        placed(
          ['app/%28shop%29/cart/page', [CART_T, SHARED_T]],
          ['app/orders/%40panel/layout', [PANEL_LAYOUT_T]],
          [
            'app/orders/layout',
            [
              ERROR_T,
              ORDERS_LAYOUT_T,
              ORDERS_CLIENT_T,
              ORDERS_T,
              PANEL_ERROR_T,
            ].sort(),
          ],
          ['app/orders/page', [SHARED_T]],
          ['app/page', [HOME_T]]
        )
      );
    });

    it('places nothing with a layout above a static page that loads no client file', () => {
      writeRoute(
        '/orders/static/page',
        { 'app/layout': [], 'app/orders/layout': [ORDERS_LAYOUT] },
        [LAYOUT_SERVER]
      );
      write(
        'project/app/orders/static/page.tsx',
        "export const dynamic = 'force-static';"
      );
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS_LAYOUT);
    });

    it('places nothing with a layout above a static page that loads no client file, in a folder named with %5F', () => {
      writeRoute(
        '/orders/_archive/page',
        { 'app/layout': [], 'app/orders/layout': [ORDERS_LAYOUT] },
        [LAYOUT_SERVER]
      );
      write(
        'project/app/orders/%5Farchive/page.tsx',
        "export const dynamic = 'force-static';"
      );
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS_LAYOUT);
    });

    it('places nothing with a layout above a page that may render statically, nor with that page', () => {
      write(
        'project/app/orders/client/page.tsx',
        "export const dynamic = 'force-static';"
      );
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS_LAYOUT);
    });
  });

  it('places nothing when a client <T> hashes at runtime, and warns which file holds it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    write(
      'static/chunks/derive.js',
      `e(T,{children:e(Derive,{children:f()}),_hash:null})`
    );
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(placed());
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toContain('static/chunks/derive.js');
    warn.mockRestore();
  });

  it('places nothing when the build did not wrap pages', () => {
    fillSplitTranslations(distDir, pageSegments());
    fillSplitTranslations(distDir, undefined);
    expect(read(PAGE_HASHES)).toBe(placed());
  });

  it('fills a placeholder an earlier build filled', () => {
    fillSplitTranslations(distDir, pageSegments());
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(expected);

    write(ORDERS_SERVER, '');
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
  });

  it.each([
    ['in a comment', `/* ${PAGE_ID_PREFIX}app/orders/page */`],
    ['in another prop', `e(X,{title:"${PAGE_ID_PREFIX}app/orders/page"})`],
    [
      'without its file',
      `e(PlacedTranslations,{id:"${PAGE_ID_PREFIX}app/orders/page"});`,
    ],
  ])(
    'places nothing with a page whose route holds its id only %s',
    (_name, code) => {
      write(ORDERS_SERVER, code);
      fillSplitTranslations(distDir, pageSegments());
      expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
    }
  );

  const fill = () => fillSplitTranslations(distDir, pageSegments());

  // A plugin that read file names from another root than Turbopack's could
  // wrap the workspace helper app/orders/page.tsx as the /orders page.
  it.each([
    ['a workspace helper named as the page', 'app/orders/page'],
    ['a longer id', segment('app/orders/page/x')],
    ["another file's name", 'apps/web/app/other/page'],
  ])('fails the build on a PlacedTranslations of %s', (_name, file) => {
    write(
      'server/chunks/ssr/helper.js',
      file.startsWith('e(') ? file : segment('app/orders/page', file)
    );
    expect(fill).toThrow(
      /server\/chunks\/ssr\/helper\.js wraps .* as a page or layout, but it is neither in this build.*experimentalSplitTranslations/s
    );
  });

  it('fails the build on a PlacedTranslations in a client file', () => {
    write('static/chunks/helper.js', segment('app/helper/page'));
    expect(fill).toThrow(
      /static\/chunks\/helper\.js wraps apps\/web\/app\/helper\/page as a page/
    );
  });

  it('places by the PlacedTranslations wrappers of a project in a directory named app', () => {
    const project = '[project]/app/';
    writeRoute(
      '/page',
      { 'app/layout': [], 'app/page': [HOME] },
      ['server/chunks/ssr/home.js'],
      project
    );
    writeRoute(
      '/orders/page',
      {
        'app/layout': [],
        'app/orders/page': [ORDERS, ORDERS_LAZY],
        'app/orders/error': [ERROR],
      },
      [ORDERS_SERVER],
      project
    );
    writeRoute(
      '/(shop)/cart/page',
      { 'app/layout': [], 'app/(shop)/cart/page': [CART] },
      ['server/chunks/ssr/cart.js'],
      project
    );
    writeRoute(
      '/client/page',
      { 'app/layout': [], 'app/client/page': [CLIENT_PAGE] },
      ['server/chunks/ssr/client.js'],
      project
    );
    write('server/chunks/ssr/home.js', segment('app/page', 'app/app/page'));
    write(
      'server/chunks/ssr/cart.js',
      segment('app/%28shop%29/cart/page', 'app/app/%28shop%29/cart/page')
    );
    write(ORDERS_SERVER, segment('app/orders/page', 'app/app/orders/page'));
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(expected);
  });

  it.each([
    [
      'a compound page extension',
      '/orders/page',
      'app/orders/page.page',
      'app/orders/page',
      ['page.tsx', 'page.jsx'],
    ],
    [
      'a folder named with %5F',
      '/_orders/page',
      'app/%5Forders/page',
      'app/%255Forders/page',
      ['tsx', 'ts', 'jsx', 'js'],
    ],
  ])(
    'places by the PlacedTranslations of the only page, with %s',
    (_name, route, key, id, pageExtensions) => {
      fs.rmSync(path.join(distDir, 'server/app'), { recursive: true });
      write('server/chunks/ssr/home.js', '');
      write('server/chunks/ssr/cart.js', '');
      writeRoute(route, { 'app/layout': [], [key]: [ORDERS, ORDERS_LAZY] }, [
        ORDERS_SERVER,
      ]);
      write(ORDERS_SERVER, segment(id, `apps/web/${encodePageId(key)}`));
      fillSplitTranslations(distDir, { ...pageSegments(), pageExtensions });
      expect(read(PAGE_HASHES)).toBe(placed([id, [ORDERS_T]]));
    }
  );

  it("places nothing with a page whose PlacedTranslations is outside its route's files", () => {
    write(ORDERS_SERVER, '');
    write('server/chunks/ssr/stale.js', segment('app/orders/page'));
    write('server/app/page.js', segment('app/orders/page'));
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
  });

  it('places nothing with a page another route renders without its PlacedTranslations', () => {
    writeRoute(
      '/photos/page',
      { 'app/layout': [], 'app/orders/page': [ORDERS] },
      ['server/chunks/ssr/photos.js']
    );
    write('server/chunks/ssr/photos.js', '');
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
  });

  it('places nothing with a page whose route has no trace', () => {
    fs.rmSync(path.join(distDir, 'server/app/orders/page.js.nft.json'));
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
  });

  it('places nothing from a chunk whose name a client chunk holds, its own included', () => {
    write(ORDERS, `${read(ORDERS)};load("orders.js")`);
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(WITHOUT_ORDERS);
  });

  it('places a <T> hash that the first of its page chunks holds only as a bare token', () => {
    write('static/chunks/a.js', `x="${ORDERS_T}"`);
    writeRoute(
      '/orders/page',
      { 'app/layout': [], 'app/orders/page': ['static/chunks/a.js', ORDERS] },
      [ORDERS_SERVER]
    );
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(expected);
  });

  const ORDERS_MANIFEST = 'server/app/orders/page_client-reference-manifest.js';
  const CART_MANIFEST =
    'server/app/(shop)/cart/page_client-reference-manifest.js';

  // Trimmed from what next@16.5.1 with Turbopack writes for the /orders page.
  const COMPACT_MANIFEST = `(() => {
const p0 = "/_next/static/chunks/", p1 = "server/chunks/ssr/", p2 = "static/chunks/";
const s = [p0+"root.js",p0+"orders.js",p1+"orders.js",p2+"root.css",p2+"root.js",p2+"orders.js",p2+"orders-lazy.js"];
const r = (...a) => { const parts = []; for (let i = 0; i < a.length; i += 2) parts.push(s.slice(a[i], a[i] + a[i + 1])); return parts.length === 1 ? parts[0] : [].concat(...parts); };
const l = [[s[0],s[1]],[s[2]],[],[{"path":s[3],"inlined":false}]];
const e = (id, chunks, async = false) => ({ id, name: "*", chunks, async }), n = (id, chunks, async) => ({ "*": e(id, chunks, async) });
const m = {"moduleLoading":{"prefix":""},"clientModules":{"[project]/apps/web/app/orders/orders-client.tsx":e(60077,l[0])},"ssrModuleMapping":{"60077":n(66974,l[1])},"edgeSSRModuleMapping":{},"rscModuleMapping":{"60077":n(27570,l[2])},"edgeRscModuleMapping":{},"entryCSSFiles":{"[project]/apps/web/app/layout":l[3],"[project]/apps/web/app/orders/page":l[3]},"entryJSFiles":{"[project]/apps/web/app/layout":[s[4]],"[project]/apps/web/app/orders/page":r(4,3)}};
(globalThis.__RSC_MANIFEST ??= {})["/orders/page"] = m;
})();
`;

  it.each([
    [
      'without the final semicolon, as next@16.1 writes it',
      () => read(ORDERS_MANIFEST).replace(/;$/, ''),
    ],
    ['in the compact form of next@16.5.1', () => COMPACT_MANIFEST],
    [
      'with strings escaped as JSON does not allow',
      () =>
        COMPACT_MANIFEST.replace('["/orders/page"]', '["/\\x6frders/page"]')
          .replace(
            '"[project]/apps/web/app/orders/page":r',
            '"[project]/apps/web/app/\\x6frders/page":r'
          )
          .replace('p2+"orders.js"', 'p2+"\\x6frders.js"'),
    ],
  ])('reads a client reference manifest %s', (_name, manifest) => {
    write(ORDERS_MANIFEST, manifest());
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(expected);
  });

  it.each([
    ['throw', (code: string) => `${code}\nthrow new Error('executed');`],
    ['assign no manifest', () => ''],
    [
      'assign a manifest that is not an object',
      () => 'globalThis.__RSC_MANIFEST = 1;',
    ],
    [
      'assign a route null',
      () => 'globalThis.__RSC_MANIFEST = { "/orders/page": null };',
    ],
    [
      'assign entry chunk lists that are not lists of strings',
      () =>
        `globalThis.__RSC_MANIFEST = { "/orders/page": { entryJSFiles: { "${PROJECT}app/layout": [1] } } };`,
    ],
    [
      'assign entry chunk lists that are not an object',
      () =>
        'globalThis.__RSC_MANIFEST = { "/orders/page": { entryJSFiles: [] } };',
    ],
  ])(
    'when client reference manifests %s, warns once that the first cannot be read and places nothing',
    (_name, edit) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      for (const manifest of [ORDERS_MANIFEST, CART_MANIFEST]) {
        write(manifest, edit(read(manifest)));
      }
      fill();
      expect(read(PAGE_HASHES)).toBe(placed());
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain(
        'experimentalSplitTranslations could not read which chunks each page loads from the client reference manifest'
      );
      warn.mockRestore();
    }
  );

  it('fails the build on a PlacedTranslations that no page key of a manifest in the compact form of next@16.5.1 names', () => {
    write(ORDERS_MANIFEST, COMPACT_MANIFEST);
    write(
      'server/chunks/ssr/helper.js',
      segment('app/orders/page', 'app/orders/page')
    );
    expect(fill).toThrow(
      /server\/chunks\/ssr\/helper\.js wraps app\/orders\/page as a page or layout, but it is neither in this build/
    );
  });

  it('when a client reference manifest has no entries, as under webpack, fails the build on its PlacedTranslations wrappers and places nothing without them', () => {
    write(
      ORDERS_MANIFEST,
      `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST["/orders/page"] = {"clientModules":{}};`
    );
    expect(fill).toThrow(/it is neither in this build/);
    for (const file of [
      'server/chunks/ssr/home.js',
      ORDERS_SERVER,
      'server/chunks/ssr/cart.js',
    ]) {
      write(file, '');
    }
    fill();
    expect(read(PAGE_HASHES)).toBe(placed());
  });

  it('reads every route of a client reference manifest that holds two', () => {
    write(
      ORDERS_MANIFEST,
      `${read(ORDERS_MANIFEST)}\n${read(CART_MANIFEST).split('\n')[1]}\n`
    );
    fs.rmSync(path.join(distDir, CART_MANIFEST));
    write(
      ORDERS_SERVER,
      segment('app/orders/page') + segment('app/%28shop%29/cart/page')
    );
    fillSplitTranslations(distDir, pageSegments());
    expect(read(PAGE_HASHES)).toBe(expected);
  });

  it.each(pageIdEncodings)(
    'encodes the page id %s as the SWC plugin does',
    (id, encoded) => {
      expect(encodePageId(id)).toBe(encoded);
    }
  );
});
