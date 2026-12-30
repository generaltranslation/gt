import fs from 'node:fs';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { configJsonSchemaPath } from '../../../scripts/generate-config-schema.js';
import { IMAGE_FILE_TYPES } from '../../formats/files/supportedFiles.js';
import {
  BLOOD_CONFIG_SCHEMA_URL,
  GT_CONFIG_SCHEMA_URL,
} from '../../utils/constants.js';

const compileSchema = (path: string | URL) =>
  new Ajv({ strict: false, validateFormats: false }).compile(
    JSON.parse(fs.readFileSync(path, 'utf8'))
  );
const validateFile = compileSchema(configJsonSchemaPath);
/** Every config names its default locale, so each case here is checked with one. */
const withDefaultLocale =
  (check: (config: unknown) => boolean) => (config: object) =>
    check({ defaultLocale: 'en', ...config });
const validate = withDefaultLocale(validateFile);
const validateFor = (packageDirectory: string) =>
  withDefaultLocale(
    compileSchema(
      new URL(
        `../../../../${packageDirectory}/config-schema.json`,
        import.meta.url
      )
    )
  );

describe('GT config JSON Schema', () => {
  it('only offers native build settings in the hosted Blood schema', () => {
    const schema = new URL(
      '../../../../../assets/blood-config-schema.json',
      import.meta.url
    );
    expect(JSON.parse(fs.readFileSync(schema, 'utf8')).$id).toBe(
      BLOOD_CONFIG_SCHEMA_URL
    );
    const blood = withDefaultLocale(compileSchema(schema));
    const config = {
      blood: { mode: 'packs', chunks: { inbox: ['src/*.blood'] } },
    };
    expect(blood(config)).toBe(true);
    expect(blood({ blood: { mode: 'invalid' } })).toBe(false);
    expect(blood({ dictionary: 'dictionary.js' })).toBe(false);
    expect(validate(config)).toBe(false);
    expect(validateFor('react')(config)).toBe(false);
  });

  it('is published at GT_CONFIG_SCHEMA_URL', () => {
    expect(JSON.parse(fs.readFileSync(configJsonSchemaPath, 'utf8')).$id).toBe(
      GT_CONFIG_SCHEMA_URL
    );
  });

  it.each([
    ['a config with only its default locale', {}],
    ['files.html', { files: { html: { include: ['[locale]/*.html'] } } }],
    ['an uppercase file type alias', { files: { POT: { include: ['a'] } } }],
    ['files.gt.publish', { files: { gt: { publish: true } } }],
    [
      'preserve Mintlify IDs',
      { options: { headingIds: { format: 'mintlify', mode: 'preserve' } } },
    ],
    [
      'generate Mintlify IDs',
      { options: { headingIds: { format: 'mintlify', mode: 'generate' } } },
    ],
    [
      'Fumadocs heading IDs',
      { options: { headingIds: { format: 'fumadocs', mode: 'generate' } } },
    ],
    [
      'Fumadocs preserve-only',
      { options: { headingIds: { format: 'fumadocs', mode: 'preserve' } } },
    ],
    ['options.excludeStaticUrls', { options: { excludeStaticUrls: ['a'] } }],
    ['runtimeUrl null', { runtimeUrl: null }],
    ['framework mintlify', { framework: 'mintlify' }],
    ['an API model provider', { modelProvider: 'OPENAI' }],
    [
      'a JSON preset without include',
      { options: { jsonSchema: { '*.json': { preset: 'mintlify' } } } },
    ],
    [
      'JSON include alone',
      { options: { jsonSchema: { '*.json': { include: ['$.a'] } } } },
    ],
    [
      'JSON composite alone',
      {
        options: {
          jsonSchema: {
            '*.json': {
              composite: { '$.l': { type: 'array', include: ['$.t'] } },
            },
          },
        },
      },
    ],
    [
      'a JSON preset with include',
      {
        options: {
          jsonSchema: { '*.json': { preset: 'openapi', include: ['$.a'] } },
        },
      },
    ],
    ['skipVersionCheck', { skipVersionCheck: true }],
    [
      'an uppercase transformationFormat',
      { files: { json: { include: ['a'], transformationFormat: 'PO' } } },
    ],
    [
      'a lowercase transformationFormat',
      { files: { json: { include: ['a'], transformationFormat: 'po' } } },
    ],
  ])('accepts %s', (_name, config) => {
    expect(validate(config), JSON.stringify(validateFile.errors)).toBe(true);
  });

  it('rejects a config that names no default locale', () => {
    expect(validateFile({ locales: ['fr'] })).toBe(false);
    expect(validateFile.errors?.[0]).toMatchObject({
      keyword: 'required',
      params: { missingProperty: 'defaultLocale' },
    });
  });

  it.each([
    [
      'the removed heading option',
      { options: { experimentalAddHeaderAnchorIds: 'mintlify' } },
    ],
    ['heading ID shorthand', { options: { headingIds: 'mintlify' } }],
    ['a boolean heading option', { options: { headingIds: false } }],
    [
      'heading IDs without a format',
      { options: { headingIds: { mode: 'generate' } } },
    ],
    [
      'heading IDs without a mode',
      { options: { headingIds: { format: 'mintlify' } } },
    ],
    [
      'a generic heading format',
      { options: { headingIds: { format: 'default', mode: 'generate' } } },
    ],
    [
      'unknown heading mode',
      { options: { headingIds: { format: 'mintlify', mode: 'auto' } } },
    ],
    ['an unknown key', { unknownKey: true }],
    ['an apiKey', { apiKey: 'secret' }],
    ['a lowercase model provider', { modelProvider: 'openai' }],
    ['an unknown file type', { files: { docx: { include: ['a'] } } }],
    [
      'JSON include with composite',
      {
        options: {
          jsonSchema: {
            '*.json': {
              include: ['$.a'],
              composite: { '$.l': { type: 'array', include: ['$.t'] } },
            },
          },
        },
      },
    ],
    [
      'JSON options without include, composite or preset',
      { options: { jsonSchema: { '*.json': {} } } },
    ],
    [
      'an unknown transformationFormat',
      { files: { json: { include: ['a'], transformationFormat: 'bogus' } } },
    ],
  ])('rejects %s', (_name, config) => {
    expect(validate(config)).toBe(false);
  });
});

describe('GT config schema parsing flags', () => {
  it('validates Vue options alongside the React flags', () => {
    const withParsingFlags = (parsingFlags: unknown) => ({
      files: { gt: { parsingFlags } },
    });

    expect(
      validate(
        withParsingFlags({
          autoderive: true,
          devHotReload: { jsx: true },
          vueCompilerOptions: { whitespace: 'preserve' },
        })
      )
    ).toBe(true);
    expect(
      validate(
        withParsingFlags({
          devHotReload: { jsx: true },
          vueCompilerOptions: { unsupportedVueOption: true },
        })
      )
    ).toBe(false);
    expect(validate(withParsingFlags({ viteConfigPath: ' ' }))).toBe(false);
  });
});

describe('GT config schema static url options', () => {
  it('accepts the boolean and object forms of localizeStaticUrls', () => {
    const withOption = (localizeStaticUrls: unknown) => ({
      options: { localizeStaticUrls },
    });

    expect(validate(withOption(true))).toBe(true);
    expect(validate(withOption({ skipUntranslatedPages: true }))).toBe(true);
    expect(validate(withOption({ attributes: ['href*'] }))).toBe(true);
    expect(validate(withOption({ unknownOption: true }))).toBe(false);
  });

  it('accepts docsUrlPattern as one pattern or a list', () => {
    const withPattern = (docsUrlPattern: unknown) => ({
      options: { docsUrlPattern },
    });

    expect(validate(withPattern('/docs/[locale]'))).toBe(true);
    expect(validate(withPattern(['/docs/[locale]', '/ai/docs/[locale]']))).toBe(
      true
    );
    expect(validate(withPattern([]))).toBe(false);
    expect(validate(withPattern([1]))).toBe(false);
  });
});

describe('library config JSON Schemas', () => {
  const routing = {
    locales: ['fr'],
    prefixDefaultLocale: true,
    pathConfig: { '/about': { fr: '/a-propos' } },
  };

  it("accept gt-next's routing keys only in gt-next's schema", () => {
    expect(validateFor('next')(routing)).toBe(true);
    expect(validateFor('react')(routing)).toBe(false);
    expect(validate(routing)).toBe(false);
  });

  it('accept the CLI keys in every library schema', () => {
    const config = { locales: ['fr'], files: { gt: { publish: true } } };
    for (const directory of ['next', 'react', 'tanstack-start', 'vue']) {
      expect(validateFor(directory)(config)).toBe(true);
    }
  });
});

describe('GT config schema image file types', () => {
  it.each(IMAGE_FILE_TYPES)('accepts files.%s', (fileType) => {
    const withFiles = (files: unknown) => ({ files });

    expect(
      validate(withFiles({ [fileType]: { include: ['public/[locale]/**/*'] } }))
    ).toBe(true);
    expect(validate(withFiles({ [fileType]: { unknownOption: true } }))).toBe(
      false
    );
  });
});
