// No GT API endpoint streams server-sent events; strip the generated SSE client
// so bundles that use createApiClient do not ship unused SSE code or its bugs.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

function resolvePath(relativePath) {
  return new URL(relativePath, import.meta.url);
}

function replaceOrThrow(file, replacements) {
  let source = readFileSync(file, 'utf8');
  for (const [label, pattern, replacement] of replacements) {
    if (!pattern.test(source)) {
      throw new Error(
        `strip-sse-client: expected ${label} in ${file.pathname}`
      );
    }
    source = source.replace(pattern, replacement);
  }
  writeFileSync(file, source);
}

const spec = readFileSync(resolvePath('../spec/openapi.json'), 'utf8');
if (spec.includes('text/event-stream')) {
  throw new Error(
    'strip-sse-client: spec/openapi.json now declares a text/event-stream endpoint; remove this script and re-enable SSE.'
  );
}

const sdk = readFileSync(resolvePath('../src/generated/sdk.gen.ts'), 'utf8');
if (sdk.includes('.sse.')) {
  throw new Error(
    'strip-sse-client: src/generated/sdk.gen.ts now calls client.sse.*; remove this script and re-enable SSE.'
  );
}

rmSync(resolvePath('../src/generated/core/serverSentEvents.gen.ts'));

replaceOrThrow(resolvePath('../src/generated/client/index.ts'), [
  [
    'ServerSentEventsResult re-export',
    /export type \{\s*ServerSentEventsResult\s*\} from '\.\.\/core\/serverSentEvents\.gen';\r?\n/,
    '',
  ],
]);

replaceOrThrow(resolvePath('../src/generated/client/types.gen.ts'), [
  [
    'serverSentEvents type import',
    /import type \{\s*ServerSentEventsOptions,\s*ServerSentEventsResult,?\s*\} from '\.\.\/core\/serverSentEvents\.gen';\r?\n/,
    '',
  ],
  [
    'ServerSentEventsOptions Pick in RequestOptions',
    /,\s*Pick<\s*ServerSentEventsOptions<TData>,[\s\S]*?>/,
    '',
  ],
  [
    'SseFn type definition',
    /type SseFn = <[\s\S]*?=> Promise<ServerSentEventsResult<TData>>;\r?\n\r?\n?/,
    '',
  ],
  [
    'SseFn type argument on Client',
    /(export type Client = CoreClient<\s*RequestFn,\s*Config,\s*MethodFn,\s*BuildUrlFn),\s*SseFn,?(?=\s*>)/,
    '$1',
  ],
]);

replaceOrThrow(resolvePath('../src/generated/client/client.gen.ts'), [
  [
    'createSseClient import',
    /import \{\s*createSseClient\s*\} from '\.\.\/core\/serverSentEvents\.gen';\r?\n/,
    '',
  ],
  ['makeSseFn definition', /\s*const makeSseFn =[\s\S]*?\n\s*\};\r?\n/, '\n'],
  ['sse client methods', /\s*sse:\s*\{[\s\S]*?\},/, ''],
]);
