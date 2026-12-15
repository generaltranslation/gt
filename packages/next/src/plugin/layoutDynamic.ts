import fs from 'node:fs';
import path from 'node:path';

/** Where the SWC plugin looks for pages, as withGTConfig() resolves it. */
export type PageSegments = {
  appDir: string;
  pageExtensions: string[];
};

const DYNAMIC = /(?<![\w$])dynamic(?![\w$])/g;
// An escape that can spell a letter of `dynamic` in an identifier.
const DYNAMIC_LETTER_ESCAPE =
  /\\u(?:00(?:6[1349de]|79)|\{0*(?:6[1349de]|79)\})/i;
const EXPORT_ALL =
  /\bexport\s*(?:(?:\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n\r\u2028\u2029]*[\n\r\u2028\u2029])\s*)*\*|\bmodule\.exports\b/;

// Each use of the name `dynamic` that exports nothing, or exports a value that
// leaves the page dynamic: anything else may export it.
const HARMLESS_DYNAMIC = [
  /\bexport\s+const\s+dynamic\s*=\s*(["'])(?:auto|force-dynamic)\1(?=[ \t]*(?:\/\/[^\n]*(?:\n|$))?\s*(?:;|$|(?:export|import|const|let|var|function|async|class|type|interface|enum|declare)\b))/g,
  /\bimport\s+dynamic\s+from\s*(["'])next\/dynamic\1/g,
  /(["'])next\/dynamic\1/g,
  /\b(?:from|import)\s*(["'])[\w@./~-]+\1/g,
  /(?<!\bfunction\s*\*?\s*)(?<![\w$])dynamic\s*(?:<[^<>()]*>)?\s*\(/g,
];

/**
 * Whether a layout's code may export `dynamic` as anything but the string
 * literal `'auto'` or `'force-dynamic'`, which Next.js reads for every page
 * below it. Uses of the name it cannot tell from an export count.
 */
export function layoutMayMakeStatic(code: string): boolean {
  if (EXPORT_ALL.test(code) || DYNAMIC_LETTER_ESCAPE.test(code)) return true;
  const harmless = HARMLESS_DYNAMIC.flatMap((pattern) =>
    Array.from(code.matchAll(pattern), (match): [number, number] => [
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

const SEGMENT_FILE = /^(page|layout|default|template)\.(.+)$/;

/** The route path of a segment file, and whether it is a page file. */
type StaticRoute = { path: string[]; page: boolean };

// Route groups and parallel slots render at their parent's URL, and Next.js
// routes a folder named with %5F as one named with _.
const routePath = (directory: string) =>
  directory
    .split(/[\\/]/)
    .filter((part) => part && !/^\(.*\)$/.test(part) && !part.startsWith('@'))
    .map((part) => part.replace(/%5F/g, '_'));

const CATCH_ALL = /^\[\[?\.\.\./;

/**
 * Whether a segment file at route path `file` may render with a page at
 * route path `page`: when `file` is a prefix of `page`, or the whole of it
 * for a page file, which renders at its own URL alone. A dynamic segment of
 * either matches any segment, a catch-all any rest, and an optional
 * catch-all also no segment.
 */
function rendersWith(
  file: string[],
  page: string[],
  isPageFile: boolean
): boolean {
  const [fileSegment, ...fileRest] = file;
  const [pageSegment, ...pageRest] = page;
  if (fileSegment === undefined) {
    return (
      !isPageFile ||
      pageSegment === undefined ||
      pageSegment.startsWith('[[...')
    );
  }
  if (fileSegment.startsWith('[[...')) return true;
  if (pageSegment === undefined) return false;
  if (CATCH_ALL.test(fileSegment) || CATCH_ALL.test(pageSegment)) return true;
  return (
    (fileSegment === pageSegment ||
      fileSegment.startsWith('[') ||
      pageSegment.startsWith('[')) &&
    rendersWith(fileRest, pageRest, isPageFile)
  );
}

/**
 * The route paths of the page, layout, default and template files of the app
 * directory that may make the pages they render static, symlinks followed.
 * PlacedTranslations reads the request, so a page it wraps renders without one
 * only when such a file says so.
 */
export function findStaticRoutes({
  appDir,
  pageExtensions,
}: PageSegments): StaticRoute[] {
  const read = (
    directory: string,
    route: string,
    ancestors: Set<string>
  ): StaticRoute[] => {
    const real = fs.realpathSync(directory);
    if (ancestors.has(real)) return [];
    const visited = new Set(ancestors).add(real);
    return fs.readdirSync(directory).flatMap((name) => {
      const file = path.join(directory, name);
      if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) {
        return name.startsWith('_')
          ? []
          : read(file, `${route}/${name}`, visited);
      }
      const [, kind, extension] = SEGMENT_FILE.exec(name) ?? [];
      return extension &&
        pageExtensions.includes(extension) &&
        layoutMayMakeStatic(fs.readFileSync(file, 'utf8'))
        ? [{ path: routePath(route), page: kind === 'page' }]
        : [];
    });
  };
  return fs.existsSync(appDir) ? read(appDir, '', new Set()) : [];
}

/** Whether a static route may render the page whose Turbopack id is `id`. */
export function mayRenderStatically(
  staticRoutes: StaticRoute[],
  id: string
): boolean {
  const page = routePath(path.posix.dirname(id)).slice(1);
  return staticRoutes.some((route) =>
    rendersWith(route.path, page, route.page)
  );
}
