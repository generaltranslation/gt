import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';
import type { GTConfig } from 'generaltranslation';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { I18nConfig } from 'gt-i18n/internal';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';
import { parseEnvConfig } from '../../utils/parseEnvConfig';

function readTable(path: string): TranslationsSnapshot[string] {
  try {
    const table = JSON.parse(
      readFileSync(path, 'utf8'),
      (_key, value: unknown) => {
        if (
          typeof value === 'number' &&
          (!Number.isFinite(value) || Object.is(value, -0))
        )
          throw new RangeError();
        return value;
      }
    );
    if (table && typeof table === 'object' && !Array.isArray(table))
      return table;
  } catch {
    // JSON parse errors may quote translation content.
  }
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened:
        'Could not read a JSON translation table at files.gt.output',
      details: path,
      fix: 'Provide a JSON object with lossless translation values for each translated locale',
    })
  );
}

export function readCatalogs(
  config: NextConfig,
  projectDir: string
): TranslationsSnapshot {
  const settings = parseEnvConfig<GTConfig>(
    config.env?._GENERALTRANSLATION_I18N_CONFIG_PARAMS
  );
  const output = settings?.files?.gt?.output;
  if (
    !settings ||
    !output?.includes('[locale]') ||
    config.env?._GENERALTRANSLATION_LOCAL_TRANSLATION_ENABLED !== 'true'
  ) {
    throw new Error(
      createGtNextPluginDiagnostic({
        severity: 'Error',
        whatHappened: 'withTranslationChunks requires local translations',
        fix: 'Wrap withGTConfig, configure a local loadTranslations function and set files.gt.output to a JSON path containing [locale]',
      })
    );
  }
  const intl = new I18nConfig(settings);
  return Object.fromEntries(
    intl
      .getLocales()
      .filter((locale) => intl.requiresTranslation({ locale }))
      .map((locale) => {
        const path = resolve(
          projectDir,
          output.replaceAll('[locale]', () => locale)
        );
        return [locale, readTable(path)];
      })
  );
}
