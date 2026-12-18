import { describe, expect, it } from 'vitest';
import {
  CLIENT_SPA_RICH_ROWS,
  CLIENT_SPA_ROWS,
  T_BENCH_COUNT,
  USEGT_TOTAL,
  generateCliCodebase,
  generateClientSpaRows,
  generateMixedSsrPage,
  generateTComponentPage,
  generateUseGtPage,
} from '../generators.mjs';

describe('benchmark generators', () => {
  it('generates dialect-appropriate useGT pages and controls', () => {
    const stable = generateUseGtPage('stable');
    const v12 = generateUseGtPage('v12');
    const ctrlFr = generateUseGtPage('v12', { controlLocale: 'fr' });

    expect(stable).toContain("t('Canary label for the useGT benchmark.')");
    expect(v12).toContain('t`Canary label for the useGT benchmark.`');
    expect(v12).toContain('${{ name }}');
    expect(ctrlFr).not.toContain('gt-react');
    expect((ctrlFr.match(/<li/g) || []).length).toBe(USEGT_TOTAL);
  });

  it('generates plain and rich standalone <T> pages for both dialects', () => {
    const plainV12 = generateTComponentPage('v12', 'plain');
    const richStable = generateTComponentPage('stable', 'rich');
    const richV12 = generateTComponentPage('v12', 'rich');
    const richCtrl = generateTComponentPage('v12', 'rich', {
      controlLocale: 'fr',
    });

    expect((plainV12.match(/<T>/g) || []).length).toBe(T_BENCH_COUNT);
    expect(richStable).toContain('other={<>Several items need review.</>}');
    expect(richV12).toContain('>Several items need review.</Plural>');
    expect(richCtrl).not.toContain('gt-react');
    expect((richCtrl.match(/<p/g) || []).length).toBe(T_BENCH_COUNT);
  });

  it('generates mixed SSR and client SPA pages with unique rich rows', () => {
    const ssr = generateMixedSsrPage('v12');
    const spa = generateClientSpaRows('v12');
    expect((ssr.match(/<T>/g) || []).length).toBe(500);
    expect((spa.match(/className="row"/g) || []).length).toBe(CLIENT_SPA_ROWS);
    const richMatches = spa.match(/data-rich="">Row \d+ count/g) || [];
    expect(richMatches.length).toBe(CLIENT_SPA_RICH_ROWS);
    expect(new Set(richMatches).size).toBe(CLIENT_SPA_RICH_ROWS);
  });

  it('generates deterministic CLI codebases with matching file counts and t naming across dialects', () => {
    const a = generateCliCodebase('stable', 120, '11.4.27');
    const b = generateCliCodebase('v12', 120, '12.0.0-samsara.23');
    expect(a.files.size).toBe(b.files.size);
    expect(a.editableFile).toBe(b.editableFile);
    expect(a.editableFile).toBeTruthy();
    for (const content of a.files.values()) {
      expect(content).not.toMatch(/\bconst gt = (?:await )?(?:useGT|getGT)\(/);
    }
  });
});
