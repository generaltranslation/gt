import {
  type GenericSchema,
  never,
  optional,
  safeParse,
  strictObject,
} from 'valibot';
import { describe, expect, it } from 'vitest';
import { createDiagnosticMessage } from '../../logging/diagnostics';
import {
  GTConfigSchema,
  describeConfigIssues,
  describeConfigParseError,
  validateGTConfig,
} from '../schema';

function diagnosticFor(
  config: unknown,
  schema: GenericSchema = GTConfigSchema
): string {
  const result = safeParse(schema, config);
  expect(result.success).toBe(false);
  return createDiagnosticMessage({
    source: 'generaltranslation',
    severity: 'Error',
    ...describeConfigIssues(result.issues ?? [], 'gt.config.json'),
  });
}

describe('describeConfigIssues', () => {
  it('lists each invalid key with the received value', () => {
    const message = diagnosticFor({ locales: 'fr', localeMatcher: 'exact' });

    expect(message).toContain(
      'generaltranslation Error: gt.config.json is invalid'
    );
    expect(message).toContain(
      'locales: Invalid type: Expected Array but received "fr"'
    );
    expect(message).toContain(
      'localeMatcher: Invalid type: Expected ("lookup" | "best fit") but received "exact"'
    );
  });

  it('never echoes the value of a secret key', () => {
    const message = diagnosticFor({ apiKey: 4242424242 });

    expect(message).toContain('apiKey: expected string');
    expect(message).not.toContain('4242424242');
  });

  it('keeps a custom message for a secret key', () => {
    const message = diagnosticFor(
      { apiKey: 'secret-value' },
      strictObject({ apiKey: optional(never('Remove apiKey')) })
    );

    expect(message).toContain('apiKey: Remove apiKey');
    expect(message).not.toContain('secret-value');
  });

  it('names the invalid key inside a union option', () => {
    const message = diagnosticFor({ customMapping: { cn: { code: 5 } } });

    expect(message).toContain('customMapping.cn.code: Invalid type');
  });

  it.each([
    [{ autoderive: { jsx: true } }, 'autoderive: Invalid type'],
    [{ devHotReload: true }, 'devHotReload: Invalid type'],
    [
      { devHotReload: { jsx: true, strings: true } },
      'devHotReload.strings: Invalid key',
    ],
  ])('rejects the removed parsing flag form %j', (parsingFlags, issue) => {
    const message = diagnosticFor({ files: { gt: { parsingFlags } } });

    expect(message).toContain(`files.gt.parsingFlags.${issue}`);
  });
});

describe('validateGTConfig', () => {
  it('returns the parsed config, keeping unknown keys', () => {
    const config = { defaultLocale: 'en', custom: true };

    expect(validateGTConfig(config, 'gt.config.json')).toEqual({
      success: true,
      output: config,
    });
  });

  it('returns the diagnostic fields naming the invalid keys', () => {
    const result = validateGTConfig({ locales: 'fr' }, 'gt.config.json');

    expect(result).toEqual({
      success: false,
      diagnostic: {
        whatHappened: 'gt.config.json is invalid',
        fix: 'Correct the listed keys',
        details: [
          'defaultLocale: Required, but missing',
          'locales: Invalid type: Expected Array but received "fr"',
        ],
      },
    });
  });
});

describe('describeConfigParseError', () => {
  it('names the parse error without quoting the file content', () => {
    let error: unknown;
    try {
      JSON.parse('{"apiKey":SECRET_TOKEN}');
    } catch (caught) {
      error = caught;
    }
    const message = createDiagnosticMessage(
      describeConfigParseError(error, 'gt.config.json')
    );

    expect(message).toContain('gt.config.json could not be read as JSON');
    expect(message).toContain("Details: Unexpected token 'S'");
    expect(message).not.toContain('SECRET');
  });

  it.each([
    [
      'Unexpected token \'x\', "...abc"... is not valid JSON',
      "Unexpected token 'x'",
    ],
    ['Unexpected end of JSON input', 'Unexpected end of JSON input'],
  ])('keeps only the reason of %j', (raw, details) => {
    expect(
      describeConfigParseError(new SyntaxError(raw), 'gt.config.json').details
    ).toBe(details);
  });

  it('handles a long run of whitespace in linear time', () => {
    const started = performance.now();
    describeConfigParseError(
      new SyntaxError(`Unexpected token${' '.repeat(100_000)}x`),
      'gt.config.json'
    );
    expect(performance.now() - started).toBeLessThan(100);
  });
});
