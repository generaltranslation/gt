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

const SEGMENT_FILE = /^(?:page|layout|default|template)\.(.+)$/;

/**
 * Whether a page, layout, default or template file of the app directory may
 * make the pages it renders static. GtSegment reads the request, so a page it
 * wraps renders without one only when such a file says so.
 */
export function appMayRenderStatically({
  appDir,
  pageExtensions,
}: PageSegments): boolean {
  const read = (directory: string): boolean =>
    fs.readdirSync(directory, { withFileTypes: true }).some((entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return !entry.name.startsWith('_') && read(file);
      const extension = SEGMENT_FILE.exec(entry.name)?.[1];
      return (
        !!extension &&
        pageExtensions.includes(extension) &&
        layoutMayMakeStatic(fs.readFileSync(file, 'utf8'))
      );
    });
  return fs.existsSync(appDir) && read(appDir);
}
