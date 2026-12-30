#!/usr/bin/env node

// Build gt and gt-next first. --check compares the generated schemas instead of writing them.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as v from 'valibot';
import { toJsonSchema } from '@valibot/to-json-schema';

export const configJsonSchemaPath = fileURLToPath(
  new URL('../../../assets/config-schema.json', import.meta.url)
);

function packageSchemaPath(directory) {
  return fileURLToPath(
    new URL(`../../${directory}/config-schema.json`, import.meta.url)
  );
}

/** Users author the input shape; unsupported actions fail instead of being dropped. */
export function generateConfigJsonSchema(schema, definitions) {
  const { $schema, $id, title, description, ...rest } = toJsonSchema(schema, {
    target: 'draft-07',
    typeMode: 'input',
    errorMode: 'throw',
    definitions,
  });
  // Only the schemas published to assets.gtx.dev have an absolute $id.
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
  const cliSchema = generateConfigJsonSchema(
    GTConfigFileSchema,
    GTConfigFileSchemaDefinitions
  );
  /** @type {Array<[string, ReturnType<typeof generateConfigJsonSchema>]>} */
  const outputs = [
    [configJsonSchemaPath, cliSchema],
    [
      packageSchemaPath('blood'),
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
      packageSchemaPath(directory),
      generateConfigJsonSchema(schema, GTConfigFileSchemaDefinitions),
    ]);
  }
  const parsingFlags = (schema) =>
    schema.properties.files.properties.gt.properties.parsingFlags;
  const knownFlags = Object.entries(parsingFlags(cliSchema).properties);
  for (const [, schema] of outputs) {
    if (schema === cliSchema) continue;
    // Mixed projects need the other extractors' constraints without their autocomplete suggestions.
    const flags = parsingFlags(schema);
    flags.patternProperties = Object.fromEntries(
      knownFlags
        .filter(([key]) => !Object.hasOwn(flags.properties, key))
        .map(([key, rule]) => [`^${key}$`, rule])
    );

    // Keep shared keys in the same order across files, independently of how the groups compose.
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
