import { describe, expect, it } from 'vitest';
import { checkCanaries } from '../runner/correctness.mjs';

const expected = {
  server: '⟦fr⟧ Šçàààļéé ƀéééñçĥɱàààŕķ',
  client: '⟦fr⟧ Çļîîééñţ ƀéééñçĥɱàààŕķ',
};

function documentWith({ server, client, scripts = '' }) {
  return `<span data-bench-canary="server">${server}</span><span data-bench-canary="client">${client}</span>${scripts}`;
}

describe('checkCanaries', () => {
  it('finds the text each canary element renders', () => {
    const html = documentWith({
      server: '⟦fr⟧ Šçàààļéé<!-- --> ƀéééñçĥɱàààŕķ',
      client: expected.client,
    });
    expect(
      checkCanaries({ html, expected, label: 'fr' }).map((c) => c.found)
    ).toEqual([true, true]);
  });

  it('ignores translations that only appear in scripts', () => {
    const catalog = JSON.stringify({ a: expected.server, b: expected.client });
    const html = documentWith({
      server: 'Scale benchmark server canary',
      client: 'Scale benchmark client canary',
      scripts: `<script>self.__next_f.push([1,${JSON.stringify(catalog)}])</script><script type="application/json" data-gt-translations>${catalog}</script>`,
    });
    expect(
      checkCanaries({ html, expected, label: 'fr' }).map((c) => c.found)
    ).toEqual([false, false]);
  });
});
