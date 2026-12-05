import { expect, it } from 'vitest';
import { checkCanaries } from '../runner/correctness.mjs';

it('ignores canary translations that only appear in scripts', () => {
  const translated = '⟦fr⟧ Šçàààļéé ƀéééñçĥɱàààŕķ';
  const catalog = JSON.stringify({ a: translated });
  const html = `<span data-bench-canary="server">Scale benchmark server canary</span><script>self.__next_f.push([1,${JSON.stringify(catalog)}])</script><script type="application/json" data-gt-translations>${catalog}</script>`;
  expect(
    checkCanaries({ html, expected: { server: translated }, label: 'fr' })
  ).toMatchObject([{ found: false }]);
});
