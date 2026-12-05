import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { attribute, elements } from './html.mjs';

const sizeCache = new Map();

export function compressedSizes(buffer) {
  return {
    raw: buffer.length,
    gzip: gzipSync(buffer, { level: 9 }).length,
    brotli: brotliCompressSync(buffer, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_SIZE_HINT]: buffer.length,
      },
    }).length,
  };
}

function fileSizes(path) {
  if (!sizeCache.has(path)) {
    sizeCache.set(path, compressedSizes(readFileSync(path)));
  }
  return sizeCache.get(path);
}

function addSizes(total, sizes) {
  total.raw += sizes.raw;
  total.gzip += sizes.gzip;
  total.brotli += sizes.brotli;
  return total;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

export function staticJsTotals(appDir) {
  const staticDir = join(appDir, '.next', 'static');
  const files = walk(staticDir).filter((file) => file.endsWith('.js'));
  const total = { raw: 0, gzip: 0, brotli: 0 };
  for (const file of files) addSizes(total, fileSizes(file));
  return { files: files.length, ...total };
}

export function scriptSources(html) {
  const sources = new Set();
  for (const element of elements(html)) {
    if (element.nodeName !== 'script') continue;
    if (attribute(element, 'nomodule') !== undefined) continue;
    const src = attribute(element, 'src')?.split(/[?#]/)[0];
    if (src?.startsWith('/_next/static/')) sources.add(decodeURI(src));
  }
  return [...sources];
}

export function firstLoadJs(appDir, html) {
  const scripts = scriptSources(html);
  const total = { raw: 0, gzip: 0, brotli: 0 };
  const missing = [];
  for (const src of scripts) {
    const path = join(appDir, '.next', src.slice('/_next/'.length));
    if (existsSync(path)) addSizes(total, fileSizes(path));
    else missing.push(src);
  }
  return { scripts: scripts.length, missing, ...total };
}

export function firstStaticChunk(html) {
  return scriptSources(html)[0];
}
