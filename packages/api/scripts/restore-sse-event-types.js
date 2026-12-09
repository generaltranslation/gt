// shortcut: @hey-api/openapi-ts 0.95+ types direct client.sse.* events as `never`
// (hey-api/hey-api#4518); delete this script and its codegen step once a fixed release ships.
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../src/generated/client/types.gen.ts', import.meta.url);
const source = readFileSync(file, 'utf8');
const pattern = /(type SseFn = <[\s\S]*?options: Omit<RequestOptions<)never(,)/;

if (!pattern.test(source)) {
  throw new Error(
    `restore-sse-event-types: SseFn no longer passes never in ${file.pathname}; check whether hey-api/hey-api#4518 is fixed and remove this script.`
  );
}
writeFileSync(file, source.replace(pattern, '$1TData$2'));
