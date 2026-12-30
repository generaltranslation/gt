#!/usr/bin/env node

// Writes the gt.config.json JSON Schemas from the built valibot schemas: the
// hosted ones for CLI and Blood projects, and one in each JavaScript library
// package. Build gt and gt-next first. --check compares instead of writing.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as v from 'valibot';
import { toJsonSchema } from '@valibot/to-json-schema';

export const configJsonSchemaPath = fileURLToPath(
  new URL('../../../assets/config-schema.json', import.meta.url)
);

/** Users author the input shape; unsupported actions fail instead of being dropped. */
export function generateConfigJsonSchema(schema, definitions) {
  const { $schema, $id, title, description, ...rest } = toJsonSchema(schema, {
    target: 'draft-07',
    typeMode: 'input',
    errorMode: 'throw',
    definitions,
  });
  // Lead with the identifying keywords, as hand-written schemas do; a library
  // schema has no $id.
  return {
    $schema,
    ...($id && { $id }),
    title,
    description,
    ...rest,
  };
}

async function generateAll() {
  const { GTConfigFileSchema, GTConfigFileSchemaDefinitions } =
    await import('../dist/config/schema.js');
  const { BloodConfigFileSchema, libraryConfigEntries } =
    await import('../dist/config/editorSchemas.js');
  const { gtNextConfigEntries } =
    await import('../../next/dist/config-dir/schema.mjs');
  /** @type {Array<[string, ReturnType<typeof generateConfigJsonSchema>]>} */
  const outputs = [
    [
      configJsonSchemaPath,
      generateConfigJsonSchema(
        GTConfigFileSchema,
        GTConfigFileSchemaDefinitions
      ),
    ],
    [
      fileURLToPath(
        new URL('../../../assets/blood-config-schema.json', import.meta.url)
      ),
      generateConfigJsonSchema(
        BloodConfigFileSchema,
        GTConfigFileSchemaDefinitions
      ),
    ],
  ];
  for (const [directory, entries] of Object.entries(
    libraryConfigEntries(gtNextConfigEntries)
  )) {
    const library = `gt-${directory}`;
    const schema = v.pipe(
      v.strictObject(entries),
      v.metadata({
        title: `General Translation Configuration for ${library}`,
        description: `gt.config.json for a project that uses ${library} and the gt CLI`,
      })
    );
    outputs.push([
      fileURLToPath(
        new URL(`../../${directory}/config-schema.json`, import.meta.url)
      ),
      generateConfigJsonSchema(schema, GTConfigFileSchemaDefinitions),
    ]);
  }
  // Keep shared keys in the same order across files, independently of how the groups compose.
  for (const [, schema] of outputs) {
    const ordered = {};
    for (const key of Object.keys(GTConfigFileSchema.entries)) {
      if (Object.hasOwn(schema.properties, key))
        ordered[key] = schema.properties[key];
    }
    schema.properties = { ...ordered, ...schema.properties };
  }
  return outputs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outputs = await generateAll();
  if (process.argv.includes('--check')) {
    const stale = outputs.filter(
      ([path, json]) =>
        !existsSync(path) ||
        !isDeepStrictEqual(JSON.parse(readFileSync(path, 'utf8')), json)
    );
    if (stale.length) {
      console.error(
        `Out of date; run pnpm generate:config-schema:\n${stale.map(([path]) => `  ${path}`).join('\n')}`
      );
      process.exit(1);
    }
  } else {
    for (const [path, json] of outputs)
      writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`);
  }
}
