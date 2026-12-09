import fs from 'node:fs';
import path from 'node:path';
import {
  findHashTokens,
  findJsxHashes,
  findMessageReaders,
  findPinnedHashes,
  findTemplateHashes,
} from '@generaltranslation/compiler/internal';
import {
  PAGE_HASHES_PLACEHOLDER,
  PAGE_ID_PREFIX,
  SERVER_ONLY_HASHES_PLACEHOLDER,
} from '../provider/splitTranslationsPlaceholders';
import { fillCompiledFile } from './fillCompiledFile';
import { createGtNextPluginDiagnostic } from '../errors/diagnostics';
import {
  runtimeHashedClientTWarning,
  unreadableClientReferenceManifestWarning,
} from '../errors/createErrors';
import {
  findStaticRoutes,
  mayRenderStatically,
  type PageSegments,
} from './layoutDynamic';

const [SERVER_ONLY_HASHES_NAME] = SERVER_ONLY_HASHES_PLACEHOLDER.split('[');
const [PAGE_HASHES_NAME] = PAGE_HASHES_PLACEHOLDER.split('[');

// A bundler can leave a chunk of an earlier build in place, so an already
// filled placeholder is filled again.
const SERVER_ONLY_HASHES = new RegExp(
  `${SERVER_ONLY_HASHES_NAME}\\[[0-9a-f,]*\\]`,
  'g'
);
const PAGE_HASHES = new RegExp(`${PAGE_HASHES_NAME}\\[[\\w%/.:,;-]*\\]`, 'g');
// A <T> left to hash at runtime, like one holding <Derive>, can match any other <T>.
const RUNTIME_HASHED_T = /[{,]\s*["']?_hash["']?\s*:\s*null\b/;

type ClientReferenceManifest = { entryJSFiles?: Record<string, string[]> };

type RouteManifest = {
  /** The `_client-reference-manifest.js` file of the route's entry. */
  file: string;
  route: string;
  manifest: ClientReferenceManifest;
};

function findJsFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return findJsFiles(file);
    return /\.[cm]?js$/.test(entry.name) ? [file] : [];
  });
}

/**
 * Percent-encodes every byte but `A-Z a-z 0-9 / _ . -`, as the SWC plugin
 * encodes the page ids it writes.
 */
export function encodePageId(id: string): string {
  return Array.from(new TextEncoder().encode(id), (byte) => {
    const character = String.fromCharCode(byte);
    return /[\w/.-]/.test(character)
      ? character
      : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');
}

/** Pages a client translation must reach to be sent from the root. */
export const defaultHoistThreshold = 2;

const TURBOPACK_PROJECT = '[project]/';

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The id and file props as the SWC plugin writes them for the page whose
 * Turbopack entry is `entry`, or undefined for an entry outside the project:
 * the file the plugin compiled must be the entry's own, whatever page id it
 * guessed, and a comment or another string naming the page does not count.
 */
function segmentPattern(encodedId: string, entry: string): RegExp | undefined {
  if (!entry.startsWith(TURBOPACK_PROJECT)) return undefined;
  const id = escapeRegExp(`${PAGE_ID_PREFIX}${encodedId}`);
  const file = escapeRegExp(
    encodePageId(entry.slice(TURBOPACK_PROJECT.length))
  );
  return new RegExp(`\\bid:\\s*(["'])${id}\\1,\\s*file:\\s*(["'])${file}\\2`);
}

/** The id and file props of every GtSegment the SWC plugin wrote. */
const SEGMENT = new RegExp(
  `\\bid:\\s*(["'])${escapeRegExp(PAGE_ID_PREFIX)}([\\w%/.-]*)\\1,\\s*file:\\s*(["'])([\\w%/.-]*)\\3`,
  'g'
);

type Segment = { compiledFile: string; id: string; file: string };

const findSegments = (compiledFile: string, code: string): Segment[] =>
  Array.from(code.matchAll(SEGMENT), (match) => ({
    compiledFile,
    id: match[2],
    file: match[4],
  }));

/**
 * Throws unless every GtSegment wraps the page entry of the route manifests
 * that it names: otherwise the SWC plugin read a file name from a root other
 * than the one withGTConfig() pinned, and may have wrapped a module that is
 * no page.
 */
function checkSegments(
  segments: Segment[],
  routes: RouteManifest[],
  pageIds: Map<string, string>
): void {
  const pages = new Set(
    routes.flatMap(({ manifest }) =>
      Object.keys(manifest.entryJSFiles ?? {})
        .filter((key) => pageIds.has(key) && key.startsWith(TURBOPACK_PROJECT))
        .map(
          (key) =>
            `${pageIds.get(key)}:${encodePageId(key.slice(TURBOPACK_PROJECT.length))}`
        )
    )
  );
  const segment = segments.find(({ id, file }) => !pages.has(`${id}:${file}`));
  if (!segment) return;
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened: `${segment.compiledFile} wraps ${decodeURIComponent(segment.file)} as a page, but it is no page of this build`,
      why: 'Turbopack named the file from a root other than the turbopack.root and outputFileTracingRoot that withGTConfig() set',
      fix: 'Set turbopack.root and outputFileTracingRoot in next.config to the same directory, and keep plugins and deployment adapters from changing them',
      wayOut: 'turn off experimentalSplitTranslations',
    })
  );
}

const MANIFEST_ENTRY =
  /globalThis\.__RSC_MANIFEST\[("(?:[^"\\]|\\.)*")\]\s*=\s*/g;

/** The JSON object that starts at `start`, or undefined when it does not close. */
function readJsonObject(code: string, start: number): string | undefined {
  if (code[start] !== '{') return undefined;
  let depth = 0;
  let inString = false;
  for (let index = start; index < code.length; index++) {
    const char = code[index];
    if (inString) {
      if (char === '\\') index++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) {
      return code.slice(start, index + 1);
    }
  }
  return undefined;
}

/**
 * The manifests a client reference manifest file assigns, read as data
 * whatever code Next.js writes around them: undefined when one cannot be
 * read.
 */
function parseClientReferenceManifests(
  code: string
): Record<string, ClientReferenceManifest> | undefined {
  const manifests: Record<string, ClientReferenceManifest> = {};
  for (const match of Array.from(code.matchAll(MANIFEST_ENTRY))) {
    const json = readJsonObject(code, match.index! + match[0].length);
    if (json === undefined) return undefined;
    try {
      manifests[JSON.parse(match[1]) as string] = JSON.parse(json);
    } catch {
      return undefined;
    }
  }
  return Object.keys(manifests).length ? manifests : undefined;
}

const STRING = String.raw`"(?:[^"\\]|\\.)*"`;
const COMPACT_ENTRY = String.raw`(${STRING})\s*:\s*(?:l\[\d+\]|r\([\d,\s]+\)|\[\s*(?:s\[\d+\]\s*(?:,\s*)?)*\])\s*(?:,\s*)?`;
const COMPACT_ROUTE = new RegExp(
  String.raw`\(\s*globalThis\.__RSC_MANIFEST\s*\?\?=\s*\{\s*\}\s*\)\s*\[\s*(${STRING})\s*\]\s*=\s*[\p{ID_Start}$_][\p{ID_Continue}$]*`,
  'gu'
);
const COMPACT_ENTRIES = new RegExp(
  String.raw`"entryJSFiles"\s*:\s*\{\s*((?:${COMPACT_ENTRY})*)\}`,
  'g'
);

/**
 * The entry keys of a manifest in the compact form of next@16.5, without the
 * chunk lists that its code builds: undefined when the file has another form.
 */
function parseCompactManifestEntries(
  code: string
): Record<string, ClientReferenceManifest> | undefined {
  const routes = Array.from(code.matchAll(COMPACT_ROUTE));
  const entries = Array.from(code.matchAll(COMPACT_ENTRIES));
  if (routes.length !== 1 || entries.length !== 1) return undefined;
  const keys = entries[0][1].matchAll(new RegExp(COMPACT_ENTRY, 'g'));
  try {
    return {
      [JSON.parse(routes[0][1])]: {
        entryJSFiles: Object.fromEntries(
          Array.from(keys, ([, key]) => [JSON.parse(key) as string, []])
        ),
      },
    };
  } catch {
    return undefined;
  }
}

// A route whose chunk lists cannot be read could load any chunk, so then no
// chunk is known to be one page's alone.
function readRouteManifests(
  distDir: string
): { routes: RouteManifest[]; chunksRead: boolean } | undefined {
  const routes: RouteManifest[] = [];
  let chunksRead = true;
  const files = findJsFiles(path.join(distDir, 'server', 'app')).filter(
    (file) => file.endsWith('_client-reference-manifest.js')
  );
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8');
    let manifests = parseClientReferenceManifests(code);
    if (!manifests) {
      if (chunksRead) {
        console.warn(
          unreadableClientReferenceManifestWarning(path.relative(distDir, file))
        );
      }
      chunksRead = false;
      manifests = parseCompactManifestEntries(code);
      if (!manifests) return undefined;
    }
    for (const [route, manifest] of Object.entries(manifests)) {
      routes.push({ file, route, manifest });
    }
  }
  return { routes, chunksRead };
}

/**
 * The page ids of Turbopack's entries by their keys, which name the file of
 * the entry without its last extension, from a root that only the key of each
 * route's own page entry shows.
 */
function findPageIds(
  routes: RouteManifest[],
  pageExtensions: string[]
): Map<string, string> {
  const pageNames = new Set(
    pageExtensions.map((extension) =>
      `page.${extension}`.replace(/\.[^.]*$/, '')
    )
  );
  // The segments of a page entry's path from the project, ending in `page`.
  const pagePath = (segments: string[]) =>
    segments.length > 1 && pageNames.has(segments[segments.length - 1])
      ? [...segments.slice(0, -1), 'page']
      : undefined;
  const prefixes = new Set<string>();
  for (const { route, manifest } of routes) {
    if (!manifest.entryJSFiles) return new Map();
    const routeSegments = `app${route}`.split('/');
    for (const key of Object.keys(manifest.entryJSFiles)) {
      const segments = key.split('/');
      const page = pagePath(segments.slice(-routeSegments.length));
      // Next.js routes a folder named with %5F as one named with _.
      if (page?.join('/').replace(/%5F/g, '_') === `app${route}`) {
        prefixes.add(`${segments.slice(0, -routeSegments.length).join('/')}/`);
        break;
      }
    }
  }
  if (prefixes.size !== 1) return new Map();
  const [prefix] = Array.from(prefixes);
  const pageIds = new Map<string, string>();
  for (const { manifest } of routes) {
    for (const key of Object.keys(manifest.entryJSFiles!)) {
      const segments = key.slice(prefix.length).split('/');
      const page = key.startsWith(prefix) && pagePath(segments);
      if (page && page[0] === 'app') {
        pageIds.set(key, encodePageId(page.join('/')));
      }
    }
  }
  return pageIds;
}

/**
 * The pages whose GtSegment is in the server files of every route that
 * renders them: the route's entry and the files its trace lists.
 */
function findWrappedPages(
  distDir: string,
  routes: RouteManifest[],
  pageIds: Map<string, string>
): Set<string> {
  const serverDir = path.join(distDir, 'server') + path.sep;
  const codeByFile = new Map<string, string>();
  const read = (file: string) => {
    if (!codeByFile.has(file)) {
      codeByFile.set(file, fs.readFileSync(file, 'utf8'));
    }
    return codeByFile.get(file)!;
  };
  const wrapped = new Set<string>();
  const unwrapped = new Set<string>();
  for (const { file, manifest } of routes) {
    const entry = file.replace(/_client-reference-manifest\.js$/, '.js');
    const trace = `${entry}.nft.json`;
    const traced: string[] = fs.existsSync(trace)
      ? (JSON.parse(read(trace)) as { files: string[] }).files.map((traced) =>
          path.resolve(path.dirname(trace), traced)
        )
      : [];
    const routeFiles = [entry, ...traced].filter(
      (routeFile) =>
        routeFile.startsWith(serverDir) &&
        /\.[cm]?js$/.test(routeFile) &&
        fs.existsSync(routeFile)
    );
    for (const key of Object.keys(manifest.entryJSFiles ?? {})) {
      const id = pageIds.get(key);
      if (!id) continue;
      const segment = segmentPattern(id, key);
      const found =
        segment !== undefined &&
        routeFiles.some((routeFile) => segment.test(read(routeFile)));
      (found ? wrapped : unwrapped).add(id);
    }
  }
  unwrapped.forEach((id) => wrapped.delete(id));
  return wrapped;
}

/**
 * The names of the client files that the code of any client file holds, its
 * own included.
 */
function findNamedFiles(clientCode: Map<string, string>): Set<string> {
  const names = new Set(
    Array.from(clientCode.keys(), (file) => path.posix.basename(file))
  );
  const lengths = new Set(Array.from(names, (name) => name.length));
  const named = new Set<string>();
  // Every name ends in "js", so only text that ends there can be one.
  clientCode.forEach((code) => {
    for (
      let end = code.indexOf('js') + 2;
      end > 1;
      end = code.indexOf('js', end) + 2
    ) {
      lengths.forEach((length) => {
        const name = code.slice(end - length, end);
        if (length <= end && names.has(name)) named.add(name);
      });
    }
  });
  return named;
}

/**
 * The client hashes to send with each wrapped page that no segment file may
 * make static: those whose every file in `filesByHash` is a client file only
 * such pages' entries load, fewer of them than hoistThreshold.
 */
function placePageHashes(
  distDir: string,
  pageSegments: PageSegments,
  segments: Segment[],
  hoistThreshold: number,
  clientCode: Map<string, string>,
  clientHashes: Set<string>,
  filesByHash: Map<string, string[]>
): Map<string, string[]> {
  const read = readRouteManifests(distDir);
  if (!read) return new Map();
  const { routes } = read;
  const pageIds = findPageIds(routes, pageSegments.pageExtensions);
  checkSegments(segments, routes, pageIds);
  if (!read.chunksRead) return new Map();
  // A static page is rendered once, so its seed cannot follow the request's
  // locale.
  const staticRoutes = findStaticRoutes(pageSegments);
  const wrappedPages = new Set(
    Array.from(findWrappedPages(distDir, routes, pageIds)).filter(
      (id) => !mayRenderStatically(staticRoutes, decodeURIComponent(id))
    )
  );

  const entriesByFile = new Map<string, Set<string>>();
  for (const { manifest } of routes) {
    for (const [entry, files] of Object.entries(manifest.entryJSFiles ?? {})) {
      for (const file of files) {
        const entries = entriesByFile.get(file) ?? new Set();
        entriesByFile.set(file, entries.add(entry));
      }
    }
  }
  const namedFiles = findNamedFiles(clientCode);
  const pagesOf = (file: string) => {
    // A chunk another chunk names can be loaded lazily, by any page.
    if (namedFiles.has(path.posix.basename(file))) return undefined;
    const ids = Array.from(entriesByFile.get(file) ?? [], (entry) =>
      pageIds.get(entry)
    );
    return ids.length && ids.every((id) => id && wrappedPages.has(id))
      ? (ids as string[])
      : undefined;
  };
  const pagesByFile = new Map(
    Array.from(clientCode.keys(), (file) => [file, pagesOf(file)])
  );

  const hashesByPage = new Map<string, string[]>();
  clientHashes.forEach((hash) => {
    const files = filesByHash.get(hash) ?? [];
    if (files.some((file) => !pagesByFile.get(file))) return;
    const pages = new Set(files.flatMap((file) => pagesByFile.get(file)!));
    if (!pages.size || pages.size >= hoistThreshold) return;
    pages.forEach((page) => {
      if (!hashesByPage.has(page)) hashesByPage.set(page, []);
      hashesByPage.get(page)!.push(hash);
    });
  });
  return hashesByPage;
}

/**
 * Writes into the placeholders of the compiled server files the <T> and t
 * hashes in server output that no browser output holds, and, when the SWC plugin
 * wrapped the pages of this build in GtSegment, those each page sends itself.
 */
export function fillSplitTranslations(
  distDir: string,
  pageSegments: PageSegments | undefined,
  hoistThreshold: number
): void {
  const clientCode = new Map(
    findJsFiles(path.join(distDir, 'static')).map((file) => [
      path.relative(distDir, file).split(path.sep).join('/'),
      fs.readFileSync(file, 'utf8'),
    ])
  );
  const serverHashes = new Set<string>();
  const clientHashes = new Set<string>();
  const heads = new Map<string, { text: string; open: boolean }>();
  const pinned = new Set<string>();
  const readers: ReturnType<typeof findMessageReaders>[] = [];
  const segments: Segment[] = [];
  const read = (code: string, hashes: Set<string>) => {
    findJsxHashes(code).forEach((hash) => hashes.add(hash));
    for (const [hash, head] of findTemplateHashes(code)) {
      heads.set(hash, head);
      hashes.add(hash);
    }
    findPinnedHashes(code).forEach((hash) => pinned.add(hash));
    readers.push(findMessageReaders(code));
  };
  clientCode.forEach((code, file) => {
    segments.push(...findSegments(file, code));
    read(code, clientHashes);
  });
  const placeholderFiles: string[] = [];
  for (const file of findJsFiles(path.join(distDir, 'server'))) {
    const code = fs.readFileSync(file, 'utf8');
    segments.push(...findSegments(path.relative(distDir, file), code));
    read(code, serverHashes);
    if (
      code.includes(SERVER_ONLY_HASHES_NAME) ||
      code.includes(PAGE_HASHES_NAME)
    ) {
      placeholderFiles.push(file);
    }
  }
  const filesByHash = new Map<string, string[]>();
  const hold = (hash: string, file: string) => {
    const files = filesByHash.get(hash);
    if (files) files.push(file);
    else filesByHash.set(hash, [file]);
  };
  clientCode.forEach((code, file) => {
    new Set(findHashTokens(code)).forEach((hash) => hold(hash, file));
  });
  // A message hashed at runtime can be rendered on any page, so each t
  // translation its text can build (the same text, or text that starts with
  // its head) stays in the root.
  const byText = new Map<string, string[]>();
  heads.forEach(({ text, open }, hash) => {
    if (open) return;
    if (!byText.has(text)) byText.set(text, []);
    byText.get(text)!.push(hash);
  });
  const sorted = Array.from(heads, ([hash, { text }]) => [text, hash]).sort(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)
  );
  readers.forEach(({ texts, heads: readerHeads }) => {
    texts.forEach((text) =>
      byText.get(text)?.forEach((hash) => pinned.add(hash))
    );
    readerHeads.forEach((head) => {
      let low = 0;
      for (let high = sorted.length; low < high; ) {
        const middle = (low + high) >>> 1;
        if (sorted[middle][0] < head) low = middle + 1;
        else high = middle;
      }
      for (; sorted[low]?.[0].startsWith(head); low++)
        pinned.add(sorted[low][1]);
    });
  });
  pinned.forEach((hash) => {
    serverHashes.delete(hash);
    clientHashes.delete(hash);
  });
  const serverOnlyHashes = Array.from(serverHashes).filter(
    (hash) => !filesByHash.has(hash)
  );

  const runtimeHashedFile = Array.from(clientCode.keys()).find((file) =>
    RUNTIME_HASHED_T.test(clientCode.get(file)!)
  );
  if (runtimeHashedFile) {
    console.warn(runtimeHashedClientTWarning(runtimeHashedFile));
  }
  const split = clientCode.size > 0 && !runtimeHashedFile;
  const hashes = split ? serverOnlyHashes.sort() : [];
  const placed = pageSegments
    ? Array.from(
        placePageHashes(
          distDir,
          pageSegments,
          segments,
          hoistThreshold,
          clientCode,
          clientHashes,
          filesByHash
        )
      )
    : [];
  const pages = split ? placed : [];
  const fills: [pattern: RegExp, filled: string][] = [
    [SERVER_ONLY_HASHES, `${SERVER_ONLY_HASHES_NAME}[${hashes.join(',')}]`],
    [
      PAGE_HASHES,
      `${PAGE_HASHES_NAME}[${pages
        .map(([id, pageHashes]) => `${id}:${pageHashes.sort().join(',')}`)
        .sort()
        .join(';')}]`,
    ],
  ];
  for (const file of placeholderFiles) fillCompiledFile(distDir, file, fills);
}
