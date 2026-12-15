import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import type { Field, createSdkExtractor } from './extract.ts';
import type { SdkPage } from './pages.ts';

// The generated SDK includes operations that are deliberately absent from the public spec.
const contract: {
  paths: Record<
    string,
    Record<string, { operationId: string; 'x-internal'?: boolean }>
  >;
} = JSON.parse(
  readFileSync(
    new URL('../../../packages/api/spec/openapi.json', import.meta.url),
    'utf8'
  )
);
const internalOperations = Object.values(contract.paths).flatMap((path) =>
  Object.values(path)
    .filter((op) => op['x-internal'])
    .map((op) => op.operationId.toLowerCase())
);

const name = v.pipe(v.string(), v.nonEmpty('Expected a non-empty string.'));
const reference = v.strictObject({ from: name, symbol: name });

type Block = SdkPage['blocks'][number];
type Fields = Record<string, Field>;
type SymbolFacts = {
  parameters?: Fields;
  properties?: Fields;
  returns?: string[];
};

function attributes(block: Block) {
  const values = new Map<string, string>();
  for (const attr of block.attributes) {
    assert(
      attr.type === 'mdxJsxAttribute' && typeof attr.value === 'string',
      `<${block.name}> requires literal string attributes.`
    );
    assert(
      !values.has(attr.name),
      `Duplicate ${attr.name} on <${block.name}>.`
    );
    values.set(attr.name, attr.value);
  }
  return Object.fromEntries(values);
}

export function collectSdkFacts(
  pages: Iterable<SdkPage>,
  extract: ReturnType<typeof createSdkExtractor>
) {
  const symbols = new Map<string, SymbolFacts>();
  for (const { blocks, path, content } of pages) {
    assert(
      !/userTokenProvider/i.test(content),
      `${path}: Do not publish internal authentication.`
    );
    for (const block of blocks) {
      try {
        assert(
          block.name === 'SDKParameters' ||
            block.name === 'SDKProperties' ||
            block.name === 'SDKReturns',
          `Unexpected <${block.name}>.`
        );
        assert(
          !block.children.length,
          `<${block.name}> must be self-closing. Document fields in the SDK.`
        );
        if (block.name !== 'SDKReturns')
          assert(
            block.type === 'mdxJsxFlowElement',
            `Put <${block.name}> on its own line.`
          );
        const source = v.parse(reference, attributes(block));
        const key = `${source.from}#${source.symbol}`;
        const facts = extract(source.from, source.symbol);
        const selected = symbols.get(key) ?? {};
        if (block.name === 'SDKReturns') {
          assert(facts.kind === 'function', `${key} has no return type.`);
          selected.returns = facts.returns();
        } else if (block.name === 'SDKParameters') {
          assert(facts.kind === 'function', `${key} is not a function.`);
          selected.parameters = Object.fromEntries(facts.parameters());
        } else {
          selected.properties = Object.fromEntries(facts.properties());
        }
        const fields =
          block.name === 'SDKParameters'
            ? selected.parameters
            : selected.properties;
        if (block.name !== 'SDKReturns')
          assert(
            fields && Object.keys(fields).length,
            `No public fields for ${key}.`
          );
        const missing = Object.entries(fields ?? {})
          .filter(([, field]) => !field.description)
          .map(([key]) => key);
        assert(
          !missing.length,
          `Missing SDK descriptions for ${missing.join(', ')}. Add TSDoc to ${source.symbol}.`
        );
        const codes = [
          ...Object.values(fields ?? {}).flatMap((field) =>
            field.default ? [field.type, field.default] : [field.type]
          ),
          ...(selected.returns ?? []),
        ];
        assert(
          codes.every((type) => !/[\r\n`]/.test(type)),
          `Cannot safely render a multiline or backtick value for ${key}.`
        );
        symbols.set(key, selected);
      } catch (error) {
        throw new Error(
          `${path}:${block.position?.start.line}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
  const result = {
    schemaVersion: 1,
    symbols: Object.fromEntries(
      [...symbols].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    ),
  };
  const serialized = JSON.stringify(result).toLowerCase();
  assert(
    !serialized.includes('usertokenprovider') &&
      !internalOperations.some((operation) => serialized.includes(operation)),
    'Do not publish internal authentication or operations.'
  );
  return result;
}
