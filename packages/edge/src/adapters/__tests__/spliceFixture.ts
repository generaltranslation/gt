import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { GTSpliceManifestInput } from '../../core/types';

/** One hash per locale, as `hashStrategy: 'locale'` builds. */
export const FR_HASH = 'frlocale01';
export const APP = '/assets/app-abc123.js';
export const LAZY = '/assets/lazy-def456.js';
export const VENDOR = '/assets/vendor-789xyz.js';

export const APP_SOURCE =
  'const __gt=["Hello"];\nimport "./vendor-789xyz.js";\nconst lazy = () => import("./lazy-def456.js");\nexport { lazy };\n';
export const LAZY_SOURCE =
  'const __gt=["Lazy page"];\nexport const label = __gt[0];\n';
export const VENDOR_SOURCE = 'export const vendor = "react";\n';
export const FR_APP_HEADER = '["Bonjour"]\n';
export const FR_LAZY_HEADER = '["Page différée"]\n';

export const manifest: GTSpliceManifestInput = {
  version: 1,
  defaultLocale: 'en',
  locales: ['en', 'fr'],
  routing: 'path',
  chunks: {
    [APP]: {
      locales: {
        fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/apphead01.json' },
      },
    },
    [LAZY]: {
      locales: {
        fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/lazyhead1.json' },
      },
    },
  },
  passthroughChunks: [VENDOR],
};

export const localized = (file: string) => `/_gt/fr/${FR_HASH}${file}`;

export const SSR_DOCUMENT = `<!doctype html><html><head><link rel="stylesheet" href="/assets/app-abc123.css"><link rel="modulepreload" href="${VENDOR}"><script type="module" async src="${APP}"></script></head><body><p>Bonjour</p><script>window.$_TSR={manifest:{routes:{"/about":{preloads:["${LAZY}"]}}}}</script><script type="module">import("${APP}")</script></body></html>`;

export async function writeTree(
  base: string,
  files: Record<string, string>
): Promise<void> {
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(base, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
}

/** A client build: chunks, and the headers and manifest under `_gt-headers/`. */
export const clientFiles = (): Record<string, string> => ({
  'assets/app-abc123.js': APP_SOURCE,
  'assets/lazy-def456.js': LAZY_SOURCE,
  'assets/vendor-789xyz.js': VENDOR_SOURCE,
  'assets/app-abc123.css': 'body{}',
});

export const headerFiles = (): Record<string, string> => ({
  'fr/apphead01.json': FR_APP_HEADER,
  'fr/lazyhead1.json': FR_LAZY_HEADER,
  'manifest.json': JSON.stringify(manifest),
});

export function buildFiles(): Record<string, string> {
  return {
    ...clientFiles(),
    ...Object.fromEntries(
      Object.entries(headerFiles()).map(([file, contents]) => [
        `_gt-headers/${file}`,
        contents,
      ])
    ),
  };
}

export function htmlResponse(
  html: string,
  headers: Record<string, string> = {}
): Response {
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-length': String(new TextEncoder().encode(html).length),
      ...headers,
    },
  });
}

/** A body that arrives one byte at a time, splitting every URL. */
export function byteStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index >= bytes.length) controller.close();
      else controller.enqueue(bytes.subarray(index, ++index));
    },
  });
}
