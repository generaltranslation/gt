import * as v from 'valibot';
import {
  GTConfigSchema,
  GTOutputFileConfigSchema,
  gtBatchEntries,
  gtEndpointEntries,
  gtLoaderEntries,
  gtLocaleEntries,
  gtRuntimeLocaleEntries,
} from 'generaltranslation/config-schema';
import { BLOOD_CONFIG_SCHEMA_URL } from '../utils/constants.js';
import {
  bloodBuildSchema,
  FilesOptionsSchema,
  jsProjectEntries,
  parsingEntries,
  releaseEntries,
  translationEntries,
  versionCheckEntries,
  workflowEntries,
} from './schema.js';

const core = GTConfigSchema.entries;
const flags = GTOutputFileConfigSchema.entries.parsingFlags.wrapped;
const {
  includeSourceCodeContext,
  autoderive,
  enableAutoJsxInjection,
  devHotReload,
  viteConfigPath,
  vueCompilerOptions,
} = flags.entries;

// Mixed projects can use more than one extractor, so parsingFlags stays open.
function filesWithFlags(entries: v.ObjectEntries) {
  const parsingFlags = v.pipe(
    v.looseObject(entries),
    v.metadata({ description: v.getDescription(flags) })
  );
  const gt = v.pipe(
    v.strictObject({
      ...GTOutputFileConfigSchema.entries,
      parsingFlags: v.optional(parsingFlags),
    }),
    v.metadata({ description: v.getDescription(GTOutputFileConfigSchema) })
  );
  return v.optional(
    v.pipe(
      v.strictObject({ ...FilesOptionsSchema.entries, gt: v.optional(gt) }),
      v.metadata({ description: v.getDescription(FilesOptionsSchema) })
    )
  );
}

const sharedEntries = {
  ...gtLocaleEntries,
  projectId: core.projectId,
  _versionId: core._versionId,
  _branchId: core._branchId,
  modelProvider: core.modelProvider,
  description: core.description,
  files: filesWithFlags({ includeSourceCodeContext }),
  ...translationEntries,
  ...releaseEntries,
  ...workflowEntries,
};

const javascriptEntries = {
  ...sharedEntries,
  ...gtRuntimeLocaleEntries,
  ...gtEndpointEntries,
  _disableDevHotReload: core._disableDevHotReload,
  dictionary: core.dictionary,
  ...jsProjectEntries,
  ...parsingEntries,
};

const cacheExpiry = { cacheExpiryTime: core.cacheExpiryTime };
const reactEntries = {
  ...javascriptEntries,
  ...versionCheckEntries,
  files: filesWithFlags({
    autoderive,
    includeSourceCodeContext,
    enableAutoJsxInjection,
    devHotReload,
  }),
};
const reactWebEntries = {
  ...reactEntries,
  ...cacheExpiry,
  _tagIds: core._tagIds,
};
const routerEntries = {
  ...reactWebEntries,
  localeRouting: core.localeRouting,
};

export function libraryConfigEntries(
  gtNextConfigEntries: v.ObjectEntries
): Record<string, v.ObjectEntries> {
  return {
    react: reactWebEntries,
    'react-native': reactEntries,
    'tanstack-start': routerEntries,
    next: {
      ...routerEntries,
      ...gtBatchEntries,
      ...gtLoaderEntries,
      renderSettings: core.renderSettings,
      ...gtNextConfigEntries,
    },
    node: { ...javascriptEntries, ...cacheExpiry, ...versionCheckEntries },
    svelte: { ...javascriptEntries, ...cacheExpiry },
    vue: {
      ...javascriptEntries,
      ...cacheExpiry,
      files: filesWithFlags({
        includeSourceCodeContext,
        viteConfigPath,
        vueCompilerOptions,
      }),
    },
  };
}

export const BloodConfigFileSchema: v.GenericSchema = v.pipe(
  v.strictObject({
    ...sharedEntries,
    src: v.optional(
      v.pipe(
        v.array(v.string()),
        v.description(
          'Glob patterns for Blood files relative to the app directory.'
        )
      )
    ),
    blood: bloodBuildSchema,
  }),
  v.metadata({
    $id: BLOOD_CONFIG_SCHEMA_URL,
    title: 'General Translation Configuration for Blood',
    description: 'gt.config.json for a native Blood app and the gt CLI',
  })
);
