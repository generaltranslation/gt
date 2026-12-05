import fs from 'node:fs';
import path from 'node:path';

/** Where the SWC plugin looks for pages, as withGTConfig() resolves it. */
export type PageSegments = {
  appDir: string;
  pageExtensions: string[];
};

const DYNAMIC = /(?<![\w$])dynamic(?![\w$])/g;
const EXPORT_ALL =
  /\bexport\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*\*|\bmodule\.exports\b/;

// Each use of the name `dynamic` that exports nothing, or exports a value that
// leaves the page dynamic: anything else may export it.
const HARMLESS_DYNAMIC = [
  /\bexport\s+const\s+dynamic\s*=\s*(["'])(?:auto|force-dynamic)\1(?=[ \t]*(?:\/\/[^\n]*(?:\n|$))?\s*(?:;|$|(?:export|import|const|let|var|function|async|class|type|interface|enum|declare)\b))/g,
  /\bimport\s+dynamic\s+from\s*(["'])next\/dynamic\1/g,
  /(["'])next\/dynamic\1/g,
  /(?<!\bfunction\s*\*?\s*)(?<![\w$])dynamic\s*(?:<[^<>()]*>)?\s*\(/g,
];

/**
 * Whether a layout's code may export `dynamic` as anything but the string
 * literal `'auto'` or `'force-dynamic'`, which Next.js reads for every page
 * below it. Uses of the name it cannot tell from an export count.
 */
export function layoutMayMakeStatic(code: string): boolean {
  if (EXPORT_ALL.test(code)) return true;
  const harmless = HARMLESS_DYNAMIC.flatMap((pattern) =>
    Array.from(code.matchAll(pattern), (match) => [
      match.index,
      match.index + match[0].length,
    ])
  );
  return Array.from(code.matchAll(DYNAMIC)).some(
    ({ index, 0: name }) =>
      !harmless.some(
        ([start, end]) => start <= index && index + name.length <= end
      )
  );
}

const SEGMENT_FILE = /^(page|layout|default)\.(.+)$/;

// Route groups and parallel routes leave the URL path as it is.
const isUrlSegment = (segment: string) =>
  !/^\(.+\)$/.test(segment) && !segment.startsWith('@');

type StaticSegmentFile = { name: string; urlPath: string[] };

/**
 * The page, layout and default files of the app directory that may make the
 * pages they render static, with the URL path of their folder.
 */
export function findStaticSegmentFiles({
  appDir,
  pageExtensions,
}: PageSegments): StaticSegmentFile[] {
  const read = (directory: string, urlPath: string[]): StaticSegmentFile[] =>
    fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('_')) return [];
        return read(
          file,
          isUrlSegment(entry.name) ? [...urlPath, entry.name] : urlPath
        );
      }
      const [, name, extension] = SEGMENT_FILE.exec(entry.name) ?? [];
      return name &&
        pageExtensions.includes(extension) &&
        layoutMayMakeStatic(fs.readFileSync(file, 'utf8'))
        ? [{ name, urlPath }]
        : [];
    });
  return fs.existsSync(appDir) ? read(appDir, []) : [];
}

/**
 * Whether one of these files may make the page with this id
 * (`app/orders/page`) static: one at the page's URL path, in any parallel
 * route, or a layout or default file at a URL path above it.
 */
export function mayMakePageStatic(
  files: StaticSegmentFile[],
  pageId: string
): boolean {
  const urlPath = path.posix
    .dirname(pageId)
    .split('/')
    .slice(1)
    .filter(isUrlSegment);
  return files.some(
    (file) =>
      file.urlPath.length <= urlPath.length &&
      file.urlPath.every((segment, index) => segment === urlPath[index]) &&
      (file.name !== 'page' || file.urlPath.length === urlPath.length)
  );
}
