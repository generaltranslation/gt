import path from 'node:path';
import { defineConfig, definePluginConfig } from '@hey-api/openapi-ts';

// The specifier the generated SDK imports its client types from; `output.module.resolve` points it at our client.
const SDK_CLIENT = '@generaltranslation/api-sdk-client';
const sdkClientPath = path.resolve(import.meta.dirname, 'src/client/sdkClient');

// A client plugin that emits nothing: the SDK runs on `src/client/sdkClient.ts`, so no bundled client is generated.
const sdkClient = definePluginConfig({
  name: SDK_CLIENT,
  tags: ['client'],
  config: {},
  handler: () => {},
});

export default defineConfig({
  input: './spec/openapi.json',
  output: {
    path: 'src/generated',
    module: {
      resolve: (id, { file }) =>
        id === SDK_CLIENT && file.finalPath
          ? // A module specifier has forward slashes on Windows too.
            path
              .relative(path.dirname(file.finalPath), sdkClientPath)
              .split(path.sep)
              .join('/')
          : undefined,
    },
  },
  plugins: [
    // enums: 'javascript' emits runtime const objects for named enum schemas
    // (e.g. ModelProvider), so consumers validate against generated values
    // instead of hand-maintaining allowlists.
    { name: '@hey-api/typescript', enums: 'javascript' },
    {
      name: '@hey-api/sdk',
      // Credentials are set on the client, so the SDK carries no per-operation security list.
      auth: false,
      // client: false removes the generated singleton client, so every SDK call
      // must receive a configured client (type-enforced) instead of silently
      // falling back to an unconfigured global.
      client: false,
      '~hooks': {
        symbols: {
          // One file per operation: an entry that needs one operation then loads only that one, in CommonJS too.
          getFilePath: (symbol) =>
            symbol.meta?.resource === 'operation'
              ? `sdk/${symbol.name}`
              : undefined,
        },
      },
    },
    sdkClient(),
  ],
});
