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

const [SERVER_ONLY_HASHES_NAME = ''] =
  SERVER_ONLY_HASHES_PLACEHOLDER.split('[');
const [PAGE_HASHES_NAME = ''] = PAGE_HASHES_PLACEHOLDER.split('[');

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
    id: match[2]!,
    file: match[4]!,
  }));

/**
 * Throws unless every GtSegment wraps the page or layout entry of the route
 * manifests that it names: otherwise the SWC plugin read a file name from a
 * root other than the one withGTConfig() pinned, and may have wrapped a
 * module that is neither.
 */
function checkSegments(
  segments: Segment[],
  routes: RouteManifest[],
  segmentIds: Map<string, string>
): void {
  const entries = new Set(
    routes.flatMap(({ manifest }) =>
      Object.keys(manifest.entryJSFiles ?? {})
        .filter(
          (key) => segmentIds.has(key) && key.startsWith(TURBOPACK_PROJECT)
        )
        .map(
          (key) =>
            `${segmentIds.get(key)}:${encodePageId(key.slice(TURBOPACK_PROJECT.length))}`
        )
    )
  );
  const segment = segments.find(
    ({ id, file }) => !entries.has(`${id}:${file}`)
  );
  if (!segment) return;
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened: `${segment.compiledFile} wraps ${decodeURIComponent(segment.file)} as a page or layout, but it is neither in this build`,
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
    const json = readJsonObject(code, match.index + match[0].length);
    if (json === undefined) return undefined;
    try {
      manifests[JSON.parse(match[1]!) as string] = JSON.parse(json);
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
  const keys = entries[0]![1]!.matchAll(new RegExp(COMPACT_ENTRY, 'g'));
  try {
    return {
      [JSON.parse(routes[0]![1]!)]: {
        entryJSFiles: Object.fromEntries(
          Array.from(keys, ([, key]) => [JSON.parse(key!) as string, []])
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

type AppEntries = {
  /** The id of each page and layout entry, by its key. */
  segmentIds: Map<string, string>;
  /**
   * The directory whose layout, or the nearest one above it, renders around
   * each entry that always renders inside one, as the start of an id, by its
   * key.
   */
  directories: Map<string, string>;
};

// A default file can render without the layout of its slot, so it has none.
const RENDERS_INSIDE_A_LAYOUT = ['error', 'loading', 'template', 'not-found'];

/**
 * Turbopack's entries in the app directory by their keys, which name the file
 * of the entry without its last extension, from a root that only the key of
 * each route's own page entry shows.
 */
function findAppEntries(
  routes: RouteManifest[],
  pageExtensions: string[]
): AppEntries {
  const namesOf = (kind: string) =>
    new Set(
      pageExtensions.map((extension) =>
        `${kind}.${extension}`.replace(/\.[^.]*$/, '')
      )
    );
  const pageNames = namesOf('page');
  const layoutNames = namesOf('layout');
  const boundaryNames = new Set(
    RENDERS_INSIDE_A_LAYOUT.flatMap((kind) => Array.from(namesOf(kind)))
  );
  // The segments of an entry's path from the project, ending in its kind.
  const entryPath = (segments: string[], names: Set<string>, kind: string) =>
    segments.length > 1 && names.has(segments[segments.length - 1]!)
      ? [...segments.slice(0, -1), kind]
      : undefined;
  const segmentIds = new Map<string, string>();
  const directories = new Map<string, string>();
  const prefixes = new Set<string>();
  for (const { route, manifest } of routes) {
    if (!manifest.entryJSFiles) return { segmentIds, directories };
    const routeSegments = `app${route}`.split('/');
    for (const key of Object.keys(manifest.entryJSFiles)) {
      const segments = key.split('/');
      const page = entryPath(
        segments.slice(-routeSegments.length),
        pageNames,
        'page'
      );
      // Next.js routes a folder named with %5F as one named with _.
      if (page?.join('/').replace(/%5F/g, '_') === `app${route}`) {
        prefixes.add(`${segments.slice(0, -routeSegments.length).join('/')}/`);
        break;
      }
    }
  }
  if (prefixes.size !== 1) return { segmentIds, directories };
  const [prefix = ''] = Array.from(prefixes);
  for (const { manifest } of routes) {
    for (const key of Object.keys(manifest.entryJSFiles!)) {
      const segments = key.slice(prefix.length).split('/');
      if (!key.startsWith(prefix) || segments[0] !== 'app') continue;
      const directory = segments.slice(0, -1);
      const segment =
        entryPath(segments, pageNames, 'page') ??
        entryPath(segments, layoutNames, 'layout');
      if (segment) {
        segmentIds.set(key, encodePageId(segment.join('/')));
        directories.set(key, encodePageId(directory.join('/')));
      } else if (boundaryNames.has(segments[segments.length - 1]!)) {
        // The layout of a slot is not rendered with the slot's fallback, which
        // these files of the slot can then render in.
        const inSlot = directory[directory.length - 1]?.startsWith('@');
        directories.set(
          key,
          encodePageId(directory.slice(0, inSlot ? -1 : undefined).join('/'))
        );
      }
    }
  }
  return { segmentIds, directories };
}

/**
 * The pages and layouts whose GtSegment is in the server files of every route
 * that renders them: the route's entry and the files its trace lists.
 */
function findWrappedSegments(
  distDir: string,
  routes: RouteManifest[],
  segmentIds: Map<string, string>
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
      const id = segmentIds.get(key);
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

const isLayoutId = (id: string) => id.endsWith('/layout');
const directoryOf = (id: string) => id.slice(0, id.lastIndexOf('/'));
const parentOf = (directory: string) =>
  directory.includes('/') ? directoryOf(directory) : undefined;

/**
 * The client hashes each wrapped page and layout sends: those in the client
 * files its own entry loads, less those a wrapped layout around it sends. The
 * files of any other entry, such as an error or loading file, belong to the
 * nearest wrapped layout around it. A hash stays in the root when a file
 * holding it can load without such a segment: lazily, from an entry with no
 * wrapped layout around it, or from one that may render statically.
 */
function placeSegmentHashes(
  distDir: string,
  pageSegments: PageSegments,
  segments: Segment[],
  clientCode: Map<string, string>,
  clientHashes: Set<string>,
  filesByHash: Map<string, string[]>
): Map<string, string[]> {
  const read = readRouteManifests(distDir);
  if (!read) return new Map();
  const { routes } = read;
  const { segmentIds, directories } = findAppEntries(
    routes,
    pageSegments.pageExtensions
  );
  checkSegments(segments, routes, segmentIds);
  if (!read.chunksRead) return new Map();
  // A static segment is rendered once, so its seed cannot follow the
  // request's locale, and a layout renders with every page below it.
  const staticRoutes = findStaticRoutes(pageSegments);
  const staticIds = new Set<string>();
  for (const { route, manifest } of routes) {
    const ids = Object.keys(manifest.entryJSFiles ?? {}).flatMap(
      (key) => segmentIds.get(key) ?? []
    );
    const staticPages = ids.filter(
      (id) =>
        !isLayoutId(id) &&
        mayRenderStatically(staticRoutes, decodeURIComponent(id))
    );
    // The route's own page has no entry when it loads no client file.
    const isStatic =
      staticPages.length > 0 ||
      mayRenderStatically(staticRoutes, `app${route}`);
    for (const id of isStatic ? ids : []) {
      if (isLayoutId(id) || staticPages.includes(id)) staticIds.add(id);
    }
  }
  const wrapped = new Set(
    Array.from(findWrappedSegments(distDir, routes, segmentIds)).filter(
      (id) => !staticIds.has(id)
    )
  );
  // The segment that sends the translations of an entry's files: the entry
  // itself, or the nearest wrapped layout around it.
  const ownerOf = (entry: string): string | undefined => {
    const id = segmentIds.get(entry);
    if (id && wrapped.has(id)) return id;
    for (
      let directory = directories.get(entry);
      directory;
      directory = parentOf(directory)
    ) {
      if (wrapped.has(`${directory}/layout`)) return `${directory}/layout`;
    }
    return undefined;
  };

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
  const ownersOf = (file: string) => {
    // A chunk another chunk names can be loaded lazily, by any page.
    if (namedFiles.has(path.posix.basename(file))) return undefined;
    const owners = Array.from(entriesByFile.get(file) ?? [], ownerOf);
    return owners.length && owners.every((owner) => owner)
      ? (owners as string[])
      : undefined;
  };
  const ownersByFile = new Map(
    Array.from(clientCode.keys(), (file) => [file, ownersOf(file)])
  );

  const hashesBySegment = new Map<string, string[]>();
  clientHashes.forEach((hash) => {
    const files = filesByHash.get(hash) ?? [];
    if (files.some((file) => !ownersByFile.get(file))) return;
    const owners = new Set(files.flatMap((file) => ownersByFile.get(file)!));
    const layoutDirectories = new Set(
      Array.from(owners).filter(isLayoutId).map(directoryOf)
    );
    owners.forEach((id) => {
      // A layout renders around the pages of its directory and everything below.
      for (
        let directory = isLayoutId(id)
          ? parentOf(directoryOf(id))
          : directoryOf(id);
        directory;
        directory = parentOf(directory)
      ) {
        if (layoutDirectories.has(directory)) return;
      }
      if (!hashesBySegment.has(id)) hashesBySegment.set(id, []);
      hashesBySegment.get(id)!.push(hash);
    });
  });
  return hashesBySegment;
}

/**
 * Writes into the placeholders of the compiled server files the <T> and t
 * hashes in server output that no browser output holds, and, when the SWC plugin
 * wrapped the pages and layouts of this build in GtSegment, those each of
 * them sends itself.
 */
export function fillSplitTranslations(
  distDir: string,
  pageSegments: PageSegments | undefined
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
  const sorted = Array.from(heads, ([hash, { text }]): [string, string] => [
    text,
    hash,
  ]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  readers.forEach(({ texts, heads: readerHeads }) => {
    texts.forEach((text) =>
      byText.get(text)?.forEach((hash) => pinned.add(hash))
    );
    readerHeads.forEach((head) => {
      let low = 0;
      for (let high = sorted.length; low < high;) {
        const middle = (low + high) >>> 1;
        if (sorted[middle]![0] < head) low = middle + 1;
        else high = middle;
      }
      for (
        let entry = sorted[low];
        entry?.[0].startsWith(head);
        entry = sorted[++low]
      )
        pinned.add(entry[1]);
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
        placeSegmentHashes(
          distDir,
          pageSegments,
          segments,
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
