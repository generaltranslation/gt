import { describe, expect, it } from 'vitest';
import { MARKER, accentText, pseudoLocalizeCatalog } from '../pseudo.mjs';

describe('pseudo-localization', () => {
  it('preserves ICU placeholders inside braces', () => {
    const out = accentText('Hello, {name}! You have {count} items.');
    expect(out).toContain('{name}');
    expect(out).toContain('{count}');
    expect(out).not.toContain('{ñàmé}');
  });

  it('marks each catalog entry once across ICU strings, v12 trees, and JSX objects', () => {
    const en = {
      h1: 'Save changes',
      h2: ['Welcome back, ', ['name'], ' to the app.'],
      h3: {
        i: 0,
        t: 'p',
        c: ['Hello ', { i: 1, t: 'Var', c: [] }, ' world'],
      },
      h4: {
        i: 0,
        t: 'Plural',
        d: { b: { one: 'One item', other: 'Many items' } },
      },
    };
    const { fr, entries, unmarked } = pseudoLocalizeCatalog(en);
    expect(entries).toBe(4);
    expect(unmarked).toBe(0);
    expect(fr.h1.startsWith(MARKER)).toBe(true);
    expect(fr.h2[0].startsWith(MARKER)).toBe(true);
    expect(fr.h2[1]).toEqual(['name']);
    expect(fr.h2[2].startsWith(MARKER)).toBe(false);
    expect(fr.h3.c[0].startsWith(MARKER)).toBe(true);
    expect(fr.h3.c[2].startsWith(MARKER)).toBe(false);
    expect(fr.h4.d.b.one.startsWith(MARKER)).toBe(true);
  });
});
