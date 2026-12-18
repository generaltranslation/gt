import { afterEach, expect, it, vi } from 'vitest';

const publish = vi.hoisted(() => vi.fn());
vi.mock('@generaltranslation/react-core/pure', () => ({
  updateGlobalTranslationsSnapshot: publish,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  publish.mockClear();
});

it('shares the browser index and pending packs across package instances', async () => {
  vi.stubGlobal('__generaltranslation', {});
  vi.stubGlobal('window', {});
  const fetchPack = vi.fn(async () => Response.json({ key: 'Ouvrir' }));
  vi.stubGlobal('fetch', fetchPack);

  const root = await import('../imports');
  vi.resetModules();
  const feature = await import('../imports');
  expect(feature).not.toBe(root);
  const index = { locale: 'fr', imports: { open: 'digest', button: 'digest' } };
  root.registerImports(index);
  const first = feature.joinChunk('open', Promise.resolve('first'));
  expect(fetchPack).toHaveBeenCalledTimes(1);
  await expect(
    Promise.all([first, root.joinChunk('button', Promise.resolve('second'))])
  ).resolves.toEqual(['first', 'second']);
  expect(fetchPack).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledExactlyOnceWith({ fr: { key: 'Ouvrir' } });
  expect(() => feature.registerImports({ ...index, locale: 'ja' })).toThrow(
    /fixed locale/
  );
});
