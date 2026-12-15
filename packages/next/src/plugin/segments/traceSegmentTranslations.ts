import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

type PageTrace = {
  files: string[];
  fileHashes?: string[];
  symlinks?: [number, string, number?][];
};

function* pageTraces(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) yield* pageTraces(join(dir, entry.name));
    else if (entry.isFile() && entry.name === 'page.js.nft.json')
      yield join(dir, entry.name);
  }
}

// Turbopack resolves outputFileTracingIncludes before runAfterProductionCompile writes the catalogs.
export function traceSegmentTranslations(
  distDir: string,
  catalogs: ReadonlyMap<string, string>
) {
  const server = join(distDir, 'server');
  const app = join(server, 'app');
  if (!existsSync(app)) return;

  for (const file of pageTraces(app)) {
    const trace: PageTrace = JSON.parse(readFileSync(file, 'utf8'));
    const prefix = relative(dirname(file), server).replaceAll('\\', '/') + '/';

    // Both Turbopack metadata arrays refer to positions in files, including on a repeated build.
    const indices = new Map<number, number>();
    const files: string[] = [];
    for (const [index, entry] of trace.files.entries()) {
      if (
        entry.startsWith(prefix) &&
        /^segments\.[\w-]+\.json$/.test(entry.slice(prefix.length))
      )
        continue;
      indices.set(index, files.length);
      files.push(entry);
    }
    if (!catalogs.size && files.length === trace.files.length) continue;
    trace.files = files;
    if (trace.fileHashes)
      trace.fileHashes = trace.fileHashes.filter((_, i) => indices.has(i));
    trace.symlinks = trace.symlinks?.filter((link) => {
      const index = indices.get(link[0]);
      if (index === undefined) return false;
      link[0] = index;
      return true;
    });
    for (const [catalog, hash] of catalogs) {
      trace.files.push(prefix + basename(catalog));
      trace.fileHashes?.push(hash);
    }
    writeFileSync(file, JSON.stringify(trace));
  }
}
