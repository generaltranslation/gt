import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import {
  createGTEdgeHandler,
  manifestFromStore,
  MemoryAssetStore,
} from 'gt-edge';
import gtUnplugin from '../index';
import type { GTConfig, GTSpliceDeliveryOptions } from '../config/pluginConfig';
import {
  hydrateSpliceDefaults,
  resolveSpliceConfig,
} from '../transform/splice-translations/resolveSpliceConfig';
import {
  computeChunkId,
  formatSpliceHeader,
  replaceSlotPlaceholders,
} from '../transform/splice-translations/rewriteSpliceChunk';
import { createSlotPlaceholder } from '../transform/splice-translations/slotPlaceholders';
import {
  emitSpliceBundle,
  renderLiveSwitchScript,
  type SpliceBundle,
} from '../transform/splice-translations/emitSpliceBundle';

const tempDirs: string[] = [];

function makeTempProject(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-splice-test-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

function makeGTConfig(output: string, locales = ['en', 'fr']): GTConfig {
  return {
    defaultLocale: 'en',
    locales,
    files: { gt: { output } },
  };
}

function runTransform(
  code: string,
  options: {
    delivery?: 'splice' | GTSpliceDeliveryOptions;
    gtConfig?: GTConfig;
    filename?: string;
    nodeEnv?: string;
    ssr?: boolean;
  } = {}
) {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = options.nodeEnv ?? 'production';
  try {
    const plugin = gtUnplugin.vite({
      delivery: options.delivery ?? 'splice',
      gtConfig: options.gtConfig ?? makeGTConfig('src/_gt/[locale].json'),
      logLevel: 'silent',
    });
    const raw = Array.isArray(plugin) ? plugin[0] : plugin;
    const transform =
      typeof raw.transform === 'function'
        ? raw.transform
        : (raw.transform as { handler: (...args: unknown[]) => unknown })
            .handler;
    return transform.call(
      {},
      code,
      options.filename ?? '/app/src/App.tsx',
      options.ssr ? { ssr: true } : undefined
    ) as { code: string } | null;
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveSpliceConfig & hydrateSpliceDefaults', () => {
  const validConfig = makeGTConfig('src/_gt/[locale].json', ['en', 'fr', 'zh']);

  it('resolves defaults and custom options for Vite', async () => {
    const resolved = resolveSpliceConfig(
      validConfig,
      {
        mode: 'splice',
        chunkPrefix: '/_i18n',
        headersPrefix: '/_i18n/headers',
        cookieName: 'app_loc',
        enableI18nCookieName: 'app_i18n',
        cspNonce: 'nonce-123',
      },
      { framework: 'vite', compileTimeHash: true }
    );
    expect('error' in resolved).toBe(false);
    if ('error' in resolved) return;
    const edge = await hydrateSpliceDefaults(resolved);
    expect(edge).toEqual({
      chunkPrefix: '/_i18n',
      headersPrefix: '/_i18n/headers',
      headerDeclaration: 'const __gt=',
      callee: '__gtM',
      switchPath: '/_i18n/switch',
      maxBatch: 64,
    });
    expect(resolved.cookieName).toBe('app_loc');
    expect(resolved.enableI18nCookieName).toBe('app_i18n');
    expect(resolved.cspNonce).toBe('nonce-123');
    expect(resolved.targetLocales).toEqual(['fr', 'zh']);
  });

  it('rejects non-Vite frameworks, compileTimeHash: false, missing output, missing locales, and bad locale tokens', async () => {
    expect(
      resolveSpliceConfig(
        validConfig,
        { mode: 'splice' },
        { framework: 'webpack', compileTimeHash: true }
      )
    ).toHaveProperty('error');
    expect(
      resolveSpliceConfig(
        validConfig,
        { mode: 'splice' },
        { framework: 'vite', compileTimeHash: false }
      )
    ).toHaveProperty('error');
    expect(
      resolveSpliceConfig(
        { defaultLocale: 'en', locales: ['en', 'fr'] },
        { mode: 'splice' },
        { framework: 'vite', compileTimeHash: true }
      )
    ).toHaveProperty('error');
    expect(
      resolveSpliceConfig(
        makeGTConfig('src/_gt/[locale].json', ['en']),
        { mode: 'splice' },
        { framework: 'vite', compileTimeHash: true }
      )
    ).toHaveProperty('error');

    const badLocale = resolveSpliceConfig(
      makeGTConfig('src/_gt/[locale].json', ['en', 'bad/locale']),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    expect('error' in badLocale).toBe(false);
    if (!('error' in badLocale)) {
      await expect(hydrateSpliceDefaults(badLocale)).rejects.toThrow(
        'cannot be part of a URL'
      );
    }
  });

  it('rejects conflicting delivery and experimentalSplitTranslations in buildStart', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const plugin = gtUnplugin.vite({
        delivery: 'splice',
        experimentalSplitTranslations: { enabled: true },
        gtConfig: validConfig,
        logLevel: 'silent',
      });
      const raw = Array.isArray(plugin) ? plugin[0] : plugin;
      const buildStart = raw.buildStart as () => void;
      expect(() => buildStart()).toThrow(
        'Both delivery and experimentalSplitTranslations are set'
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

describe('splice module transform', () => {
  it('transforms <T> into lazy _spliced getters, keeps source $_tree with $_spliced slot, and subscribes imported-t components via useLocale', () => {
    const res = runTransform(`
      import { T, t } from 'gt-react';
      export function App() {
        const label = t\`Save changes\`;
        return <T><p>Hello world</p></T>;
      }
      export function OnlyT() {
        return <button>{t\`Submit\`}</button>;
      }
      export function ClickOnly() {
        return <button onClick={() => alert(t\`Saved\`)}>Go</button>;
      }
      function plainHelper() {
        return t\`Helper\`;
      }
    `);
    expect(res?.code).toContain('_spliced={() => "@gt/slot:');
    expect(res?.code).toContain('$_tree: "Save changes"');
    expect(res?.code).toContain('$_spliced: "@gt/slot:');
    expect(res?.code).toContain('$_hash:');
    expect(res?.code).toMatch(/import\s*\{[^}]*useLocale/);
    expect(res?.code).toMatch(/import\s*\{[^}]*useEnableI18n/);
    const onlyTMatch = res?.code.match(
      /export function OnlyT\(\)\s*\{([\s\S]*?)\n\}/
    );
    expect(onlyTMatch?.[1]).toMatch(
      /const (_gtLocale\d*) = _gtUseLocale\d*\(\),\s*(_gtEnableI18n\d*) = _gtUseEnableI18n\d*\(\);/
    );
    expect(onlyTMatch?.[1]).toMatch(/\$_l:\s*_gtLocale\d*/);
    expect(onlyTMatch?.[1]).toMatch(/\$_e:\s*_gtEnableI18n\d*/);
    const clickOnlyMatch = res?.code.match(
      /export function ClickOnly\(\)\s*\{([\s\S]*?)\n\}/
    );
    expect(clickOnlyMatch?.[1]).not.toMatch(/gtUseLocale/);
    const helperMatch = res?.code.match(
      /function plainHelper\(\)\s*\{([\s\S]*?)\n\}/
    );
    expect(helperMatch?.[1]).not.toMatch(/gtUseLocale/);
  });

  it('subscribes owning component once for JSX list callbacks and preserves concise arrow component rewrites', () => {
    const res = runTransform(`
      import { memo } from 'react';
      import { t } from 'gt-react';
      export function List({ items }: { items: string[] }) {
        return <ul>{items.map((item) => <li key={item}>{t\`Save\`}</li>)}</ul>;
      }
      export const Label = () => t\`Save\`;
      export const MemoLabel = memo(() => t\`Cancel\`);
    `);
    const code = res!.code;

    // List subscribes once at component scope, never inside items.map(...)
    const listMatch = code.match(
      /export function List\([^)]*\)\s*\{([\s\S]*?)\n\}/
    );
    expect(listMatch).not.toBeNull();
    expect(listMatch![1].match(/_gtUseLocale\d*\(\)/g)).toHaveLength(1);
    expect(listMatch![1].match(/_gtUseEnableI18n\d*\(\)/g)).toHaveLength(1);
    const mapIdx = listMatch![1].indexOf('items.map');
    const hookIdx = listMatch![1].indexOf('_gtUseLocale');
    expect(hookIdx).toBeGreaterThan(-1);
    expect(hookIdx).toBeLessThan(mapIdx);
    const afterMap = listMatch![1].slice(mapIdx);
    expect(afterMap).not.toMatch(/_gtUseLocale/);
    expect(afterMap).toMatch(/\$_spliced:\s*"@gt\/slot:/);
    expect(afterMap).toMatch(/\$_l:\s*_gtLocale\d*/);
    expect(afterMap).toMatch(/\$_e:\s*_gtEnableI18n\d*/);

    // Concise arrow components get BOTH the hooks and the precomputed spliced slot call
    const labelMatch = code.match(
      /export const Label = \(\) => \{([\s\S]*?)\};/
    );
    expect(labelMatch).not.toBeNull();
    expect(labelMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(labelMatch![1]).toMatch(/_gtUseEnableI18n\d*\(\)/);
    expect(labelMatch![1]).toMatch(/\$_spliced:\s*"@gt\/slot:/);
    expect(labelMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);
    expect(labelMatch![1]).toMatch(/\$_e:\s*_gtEnableI18n\d*/);
    expect(code).not.toContain('t`Save`');
    expect(code).not.toContain('t`Cancel`');

    const memoMatch = code.match(
      /export const MemoLabel = memo\(\(\) => \{([\s\S]*?)\}\);/
    );
    expect(memoMatch).not.toBeNull();
    expect(memoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(memoMatch![1]).toMatch(/\$_spliced:\s*"@gt\/slot:/);
  });

  it('lowers parameter defaults after hooks and handles component detection boundaries accurately', () => {
    const res = runTransform(`
      import { memo as remember } from 'react';
      import { t, useGT } from 'gt-react';
      const suffix = '!';
      export function Button({ label = t\`Save\`, ending = suffix } = {}) {
        const suffix = '?';
        const t = useGT();
        var label;
        void suffix;
        void t;
        return label + ending;
      }
      export const Satisfied = (() => <p>{t\`Save\`}</p>) satisfies React.FC;
      export const Holder = { Component: () => <p>{t\`Save\`}</p> };
      export const Route = {
        component: function RoutePage() {
          return <p>{t\`Save\`}</p>;
        },
      };
      export const AliasedMemo = remember(
        function render() {
          return <p>{t\`Save\`}</p>;
        },
        function areEqual(a: { label?: string }, b: { label?: string }) {
          return (a.label ?? t\`Save\`) === (b.label ?? t\`Save\`);
        }
      );
      export const LazyLabels = {
        get Save() {
          return t\`Save\`;
        },
      };
    `);
    const code = res!.code;

    // Button preserves parameter scope (outer suffix & t, body var label) AFTER hooks
    // and passes $_l / $_e for React Compiler
    const buttonMatch = code.match(
      /export function Button\(([\s\S]*?)\)\s*\{([\s\S]*?)\}(?=\s*export const Satisfied)/
    );
    expect(buttonMatch).not.toBeNull();
    expect(buttonMatch![1]).not.toContain('$_spliced');
    expect(buttonMatch![2]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(buttonMatch![2]).toMatch(/_gtUseEnableI18n\d*\(\)/);
    expect(buttonMatch![2]).toMatch(/\$_spliced:\s*"@gt\/slot:/);
    expect(buttonMatch![2]).toMatch(/\$_l:\s*_gtLocale\d*/);
    expect(buttonMatch![2]).toMatch(/\$_e:\s*_gtEnableI18n\d*/);
    expect(buttonMatch![2].indexOf('_gtUseLocale')).toBeLessThan(
      buttonMatch![2].indexOf('$_spliced')
    );

    // Execute the emitted Button with shadowed body `t`, `suffix`, and `var label`
    const buttonFnSrc = code
      .match(/function Button\([\s\S]*?\}(?=\s*export const Satisfied)/)![0]
      .replace(/"@gt\/slot:[0-9a-f]+"/, '__gt[0]');
    const seenDeps: Array<{ l: string; e: boolean }> = [];
    const sandbox = {
      __gt: ['Save'],
      locale: 'en',
      suffix: '!',
      _gtUseLocale: () => sandbox.locale,
      _gtUseEnableI18n: () => true,
      useGT: () => () => 'shadowed-body-t',
      t: (site: { $_spliced: string; $_l: string; $_e: boolean }) => {
        seenDeps.push({ l: site.$_l, e: site.$_e });
        return site.$_spliced;
      },
    };
    const renderButton = vm.runInNewContext(
      `(${buttonFnSrc})`,
      sandbox
    ) as (props?: { label?: string; ending?: string }) => string;
    expect(renderButton()).toBe('Save!');
    sandbox.locale = 'fr';
    sandbox.__gt[0] = 'Enregistrer';
    expect(renderButton()).toBe('Enregistrer!');
    expect(seenDeps).toEqual([
      { l: 'en', e: true },
      { l: 'fr', e: true },
    ]);
    expect(renderButton({ label: 'Custom', ending: '.' })).toBe('Custom.');

    // satisfies React.FC, object-held Component, lowercase prop with PascalCase FunctionExpression,
    // and aliased memo arg 0 all subscribe
    const satisfiedMatch = code.match(
      /export const Satisfied = \(\(\) => \{([\s\S]*?)\}\) satisfies/
    );
    expect(satisfiedMatch).not.toBeNull();
    expect(satisfiedMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(satisfiedMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const holderMatch = code.match(/Component:\s*\(\) => \{([\s\S]*?)\n\s*\}/);
    expect(holderMatch).not.toBeNull();
    expect(holderMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(holderMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const routeMatch = code.match(
      /component:\s*function RoutePage\(\)\s*\{([\s\S]*?)\n\s*\}/
    );
    expect(routeMatch).not.toBeNull();
    expect(routeMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(routeMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const renderMatch = code.match(
      /function render\(\)\s*\{([\s\S]*?)\n\s*\},/
    );
    expect(renderMatch).not.toBeNull();
    expect(renderMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(renderMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    // memo arg 1 (areEqual comparator) and object getters must NEVER receive hooks
    const areEqualMatch = code.match(
      /function areEqual\([^)]*\)\s*\{([\s\S]*?)\n\s*\}/
    );
    expect(areEqualMatch).not.toBeNull();
    expect(areEqualMatch![1]).not.toMatch(/_gtUseLocale|_gtUseEnableI18n/);

    const getterMatch = code.match(/get Save\(\)\s*\{([\s\S]*?)\n\s*\}/);
    expect(getterMatch).not.toBeNull();
    expect(getterMatch![1]).not.toMatch(/_gtUseLocale|_gtUseEnableI18n/);
  });

  it('ignores non-React memo/forwardRef helpers while supporting React namespace, destructured, and global wrappers', () => {
    const res = runTransform(`
      import * as React from 'react';
      import * as Lodash from 'lodash-es';
      import { memo } from 'lodash-es';
      import { t } from 'gt-react';
      const { memo: reactMemo } = React;
      const genericMemo = reactMemo as <C>(component: C) => C;
      const instantiatedMemo = reactMemo<() => JSX.Element>;
      const { memo: lodashMemo } = Lodash;
      const instantiatedLodash = lodashMemo<() => string>;
      const cache = { memo: (fn: () => string) => fn };
      export const cachedLabel = memo(() => t\`Save\`);
      export const lodashDestructured = lodashMemo(() => t\`Save\`);
      export const lodashInstantiated = instantiatedLodash(() => t\`Save\`);
      export const cacheMethodLabel = cache.memo(() => t\`Save\`);
      export const ReactMemoLabel = React.memo(() => <p>{t\`Save\`}</p>);
      export const DestructuredMemoLabel = reactMemo(() => <p>{t\`Save\`}</p>);
      export const GenericMemoLabel = genericMemo(() => <p>{t\`Save\`}</p>);
      export const InstantiatedMemoLabel = instantiatedMemo(() => <p>{t\`Save\`}</p>);
    `);
    const code = res!.code;

    const cachedMatch = code.match(/cachedLabel = memo\(([\s\S]*?)\);/);
    expect(cachedMatch).not.toBeNull();
    expect(cachedMatch![1]).not.toMatch(/_gtUseLocale|_gtUseEnableI18n/);

    const lodashDestructuredMatch = code.match(
      /lodashDestructured = lodashMemo\(([\s\S]*?)\);/
    );
    expect(lodashDestructuredMatch).not.toBeNull();
    expect(lodashDestructuredMatch![1]).not.toMatch(
      /_gtUseLocale|_gtUseEnableI18n/
    );

    const lodashInstantiatedMatch = code.match(
      /lodashInstantiated = instantiatedLodash\(([\s\S]*?)\);/
    );
    expect(lodashInstantiatedMatch).not.toBeNull();
    expect(lodashInstantiatedMatch![1]).not.toMatch(
      /_gtUseLocale|_gtUseEnableI18n/
    );

    const cacheMethodMatch = code.match(
      /cacheMethodLabel = cache\.memo\(([\s\S]*?)\);/
    );
    expect(cacheMethodMatch).not.toBeNull();
    expect(cacheMethodMatch![1]).not.toMatch(/_gtUseLocale|_gtUseEnableI18n/);

    const reactMemoMatch = code.match(
      /ReactMemoLabel = React\.memo\(\(\) => \{([\s\S]*?)\}\);/
    );
    expect(reactMemoMatch).not.toBeNull();
    expect(reactMemoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(reactMemoMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const destructuredMemoMatch = code.match(
      /DestructuredMemoLabel = reactMemo\(\(\) => \{([\s\S]*?)\}\);/
    );
    expect(destructuredMemoMatch).not.toBeNull();
    expect(destructuredMemoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(destructuredMemoMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const genericMemoMatch = code.match(
      /GenericMemoLabel = genericMemo\(\(\) => \{([\s\S]*?)\}\);/
    );
    expect(genericMemoMatch).not.toBeNull();
    expect(genericMemoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(genericMemoMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const instantiatedMemoMatch = code.match(
      /InstantiatedMemoLabel = instantiatedMemo\(\(\) => \{([\s\S]*?)\}\);/
    );
    expect(instantiatedMemoMatch).not.toBeNull();
    expect(instantiatedMemoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(instantiatedMemoMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);
  });

  it('does not inject hooks into named lowercase default exports while subscribing anonymous default exports', () => {
    const namedLower = runTransform(`
      import { t } from 'gt-react';
      export default function renderLabel() {
        return <span>{t\`Save\`}</span>;
      }
    `);
    expect(namedLower!.code).not.toMatch(/_gtUseLocale|_gtUseEnableI18n/);

    const anonymous = runTransform(`
      import { t } from 'gt-react';
      export default function () {
        return <span>{t\`Save\`}</span>;
      }
    `);
    expect(anonymous!.code).toMatch(/_gtUseLocale\d*\(\)/);
    expect(anonymous!.code).toMatch(/\$_l:\s*_gtLocale\d*/);
  });

  it('keeps React Compiler directives on the outer component when wrapping translated default params', () => {
    const res = runTransform(`
      import { t } from 'gt-react';
      export function MemoButton({ label = t\`Save\` } = {}) {
        "use memo";
        return <span>{label}</span>;
      }
      export function NoMemoButton({ label = t\`Save\` } = {}) {
        "use no memo";
        return <span>{label}</span>;
      }
    `);
    const code = res!.code;

    const memoMatch = code.match(
      /export function MemoButton\([^)]*\)\s*\{\s*("use memo";[\s\S]*?)\}(?=\s*export function NoMemoButton)/
    );
    expect(memoMatch).not.toBeNull();
    expect(memoMatch![1].indexOf('"use memo"')).toBe(0);
    expect(memoMatch![1].match(/"use memo"/g)).toHaveLength(1);
    expect(memoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
    expect(memoMatch![1]).toMatch(/\$_l:\s*_gtLocale\d*/);

    const noMemoMatch = code.match(
      /export function NoMemoButton\([^)]*\)\s*\{\s*("use no memo";[\s\S]*?)\}\s*$/
    );
    expect(noMemoMatch).not.toBeNull();
    expect(noMemoMatch![1].indexOf('"use no memo"')).toBe(0);
    expect(noMemoMatch![1].match(/"use no memo"/g)).toHaveLength(1);
    expect(noMemoMatch![1]).toMatch(/_gtUseLocale\d*\(\)/);
  });

  it('strips loadTranslations, forwards custom delivery cookies, preserves explicit locale, and renames __gt / __gtM collisions', () => {
    const res = runTransform(
      `
      import { initializeGTSPA } from 'gt-react';
      const __gt = 'user-var';
      const __gtM = 'user-helper';
      const cfg = {
        locales: ['en', 'fr'],
        loadTranslations: (l) => import(\`./_gt/\${l}.json\`),
      };
      initializeGTSPA(cfg);
      export const out = [__gt, __gtM];
    `,
      {
        delivery: {
          mode: 'splice',
          cookieName: 'app_loc',
          enableI18nCookieName: 'app_i18n',
        },
      }
    );
    expect(res?.code).not.toContain('import(');
    expect(res?.code).toContain('loadTranslations: undefined');
    expect(res?.code).toContain('cacheUrl: null');
    expect(res?.code).toContain('window.__gtR');
    expect(res?.code).toContain('window.__gtL');
    expect(res?.code).toContain('localeCookieName: "app_loc"');
    expect(res?.code).toContain('enableI18nCookieName: "app_i18n"');
    // User config spreads after documentLocale so explicit locale wins over window.__gtL
    const gtLPos = res!.code.indexOf('window.__gtL');
    const cfgSpreadPos = res!.code.indexOf('...cfg');
    expect(gtLPos).toBeGreaterThan(-1);
    expect(cfgSpreadPos).toBeGreaterThan(gtLPos);
    expect(res?.code).not.toMatch(/\bconst __gt\b/);
    expect(res?.code).not.toMatch(/\bconst __gtM\b/);
  });

  it('rejects eager module-load t calls including local callback helpers while allowing lazy wrappers and render-time functions', () => {
    const eagerCases = [
      `import { t } from 'gt-react'; export const label = t\`Direct\`;`,
      `import { t } from 'gt-react'; export const label = (() => t\`IIFE\`)();`,
      `import { t } from 'gt-react'; const helper = () => t\`Helper\`; export const label = helper();`,
      `import { t } from 'gt-react'; function run(cb) { return cb(); } export const label = run(() => t\`Local CB\`);`,
      `import { t } from 'gt-react'; export const items = [1, 2].map(() => t\`Array map\`);`,
      `import { t } from 'gt-react'; const keys = Object.keys({ a: 1 }); export const labels = keys.map(() => t\`Object keys\`);`,
      `import { t } from 'gt-react'; export const labels = Array.from([1], () => t\`Array from\`);`,
    ];
    for (const source of eagerCases) {
      expect(() => runTransform(source)).toThrow(
        'A module-level t`...` call cannot update during live locale switching'
      );
    }

    const lazyCases = [
      `import { t } from 'gt-react'; export function Comp() { return t\`Render\`; }`,
      `import { t } from 'gt-react'; function defer(cb) { return () => cb(); } export const getLabel = defer(() => t\`Deferred\`);`,
      `import { t } from 'gt-react'; export const lazy = Seq([1]).map(() => t\`Lazy seq\`);`,
      `import { t } from 'gt-react'; export class Box { label = () => t\`Instance\`; }`,
    ];
    for (const source of lazyCases) {
      expect(() => runTransform(source)).not.toThrow();
    }
  });

  it('leaves SSR transforms unspliced', () => {
    const res = runTransform(
      `import { T } from 'gt-react'; export function App() { return <T>Hi</T>; }`,
      { ssr: true }
    );
    expect(res?.code).not.toContain('_spliced');
    expect(res?.code).toContain('_hash');
  });
});

describe('replaceSlotPlaceholders & formatSpliceHeader', () => {
  it('replaces placeholders with padded __gt[k] preserving offsets and emits 2-arg __gtM header', async () => {
    const hA = 'aaaaaaaaaaaaaaaa';
    const hB = 'bbbbbbbbbbbbbbbb';
    const state = resolveSpliceConfig(
      makeGTConfig('src/_gt/[locale].json'),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    state.slots.set(hA, { hash: hA, kind: 'tree', defaultValue: 'Alpha' });
    state.slots.set(hB, { hash: hB, kind: 'jsx', defaultValue: null });

    const pA = createSlotPlaceholder(hA);
    const pB = createSlotPlaceholder(hB);
    const input = [
      `const obj = { "${pA}": 1 };`,
      `// "${pA}"`,
      `const a = "${pB}", b = \`${pA}\`, c = "${pB}";`,
    ].join('\n');

    const rewritten = replaceSlotPlaceholders(input, 'assets/app.js', state);
    expect(rewritten).not.toBeNull();
    // Object key and comment must stay untouched; template + string values become __gt[0] / __gt[1]
    expect(rewritten!.code).toContain(`"${pA}": 1`);
    expect(rewritten!.code).toContain(`// "${pA}"`);
    expect(rewritten!.code).toContain('__gt[1]');
    expect(rewritten!.code).toContain('__gt[0]');
    expect(rewritten!.code.length).toBe(input.length);

    const expectedId = computeChunkId([hA, hB], 'assets/app.js');
    expect(formatSpliceHeader(state, [hA, hB], 'assets/app.js')).toBe(
      `const __gt=__gtM("${expectedId}",["Alpha",null]);\n`
    );
    expect(computeChunkId([hA, hB], 'assets/other.js')).not.toBe(expectedId);
  });
});

describe('emitSpliceBundle + gt-edge integration', () => {
  it('emits headers, localized HTML, importmap, manifest, wraps dynamic imports, and serves via gt-edge', async () => {
    const hTitle = hashSource({ source: 'Hello', dataFormat: 'MESSAGE_TREE' });
    const hLazy = hashSource({
      source: 'Lazy note',
      dataFormat: 'MESSAGE_TREE',
    });
    const hBroken = hashSource({
      source: ['Hi ', ['name']],
      dataFormat: 'MESSAGE_TREE',
    });
    const hJaPlural = hashSource({
      source: [
        [
          'count',
          'plural',
          {
            one: ['1 item for ', ['owner']],
            other: [0, ' items'],
          },
        ],
      ],
      dataFormat: 'MESSAGE_TREE',
    });

    const dir = makeTempProject({
      '_gt/fr.json': JSON.stringify({
        [hTitle]: 'Bonjour',
        [hLazy]: 'Note paresseuse',
        [hBroken]: ['Salut ', ['wrongVar']],
      }),
      '_gt/ja.json': JSON.stringify({
        [hTitle]: 'こんにちは',
        // Japanese has no `one` plural form, so omitting `owner` is valid for `ja`.
        [hJaPlural]: [['count', 'plural', { other: [0, ' 件'] }]],
      }),
    });

    const state = resolveSpliceConfig(
      makeGTConfig(path.join(dir, '_gt/[locale].json'), [
        'en',
        'fr',
        'ja',
        'es',
      ]),
      { mode: 'splice', cspNonce: 'csp-xyz' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    state.slots.set(hTitle, {
      hash: hTitle,
      kind: 'tree',
      defaultValue: 'Hello',
    });
    state.slots.set(hLazy, {
      hash: hLazy,
      kind: 'tree',
      defaultValue: 'Lazy note',
    });
    state.slots.set(hBroken, {
      hash: hBroken,
      kind: 'tree',
      defaultValue: ['Hi ', ['name']],
    });
    state.slots.set(hJaPlural, {
      hash: hJaPlural,
      kind: 'tree',
      defaultValue: [
        [
          'count',
          'plural',
          {
            one: ['1 item for ', ['owner']],
            other: [0, ' items'],
          },
        ],
      ],
    });

    const entryCode =
      'export const title = __gt[0]; export const load = () => import("./lazy.js"); export const loadTpl = () => import(`./lazy.js`);';
    const twinCode = `export const twin = __gt[0];`;
    const lazyCode = `export const note = [__gt[0], __gt[1], __gt[2]];`;
    state.chunkSlots.set('assets/entry.js', [hTitle]);
    state.chunkSlots.set('assets/twin.js', [hTitle]);
    const lazySorted = [hBroken, hJaPlural, hLazy].sort();
    state.chunkSlots.set('assets/lazy.js', lazySorted);

    const bundle: SpliceBundle = {
      'assets/entry.js': {
        type: 'chunk',
        fileName: 'assets/entry.js',
        code: entryCode,
        imports: [],
        dynamicImports: ['assets/lazy.js'],
        referencedFiles: ['assets/logo.svg'],
        viteMetadata: {
          importedCss: new Set(['assets/app.css']),
        },
      } as unknown as SpliceBundle[string],
      'assets/twin.js': {
        type: 'chunk',
        fileName: 'assets/twin.js',
        code: twinCode,
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'assets/lazy.js': {
        type: 'chunk',
        fileName: 'assets/lazy.js',
        code: lazyCode,
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'assets/logo.svg': {
        type: 'asset',
        fileName: 'assets/logo.svg',
        source: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      },
      'assets/app.css': {
        type: 'asset',
        fileName: 'assets/app.css',
        source: 'body{}',
      },
      '.vite/manifest.json': {
        type: 'asset',
        fileName: '.vite/manifest.json',
        source: '{"index.html":{"file":"assets/entry.js"}}',
      },
      '.vite/ssr-manifest.json': {
        type: 'asset',
        fileName: '.vite/ssr-manifest.json',
        source: '{"src/App.tsx":["/assets/entry.js"]}',
      },
      'assets/entry.js.map': {
        type: 'asset',
        fileName: 'assets/entry.js.map',
        source: '{}',
      },
      'index.html': {
        type: 'asset',
        fileName: 'index.html',
        source:
          '<!doctype html><html lang="en"><head><title>Using <script type="module" src="/assets/entry.js"> tags</title><link rel="modulepreload" href="/assets/lazy.js"><script type="module" src="/assets/entry.js"></script></head><body><textarea><script type="module" src="/assets/entry.js"></script></textarea></body></html>',
      },
    };

    const emitted: Record<string, string> = {};
    const result = await emitSpliceBundle(
      {
        emitFile: ({ fileName, source }) => {
          emitted[fileName] = source;
        },
      },
      bundle,
      state,
      { base: '/' }
    );

    expect(result.missingLocales).toEqual(['es']);
    expect(result.invalidTranslations).toHaveLength(1);
    expect(result.invalidTranslations[0]).toContain(`fr: ${hBroken}`);

    const entryId = computeChunkId([hTitle], 'assets/entry.js');
    const twinId = computeChunkId([hTitle], 'assets/twin.js');
    expect(twinId).not.toBe(entryId);

    const entryOut = (bundle['assets/entry.js'] as unknown as { code: string })
      .code;
    const lazyId = computeChunkId(lazySorted, 'assets/lazy.js');
    expect(entryOut).toContain(`const __gt=__gtM("${entryId}",["Hello"]);\n`);
    expect(entryOut).toContain(
      `__gtM.i(()=>import("./lazy.js"),["${lazyId}"])`
    );
    expect(entryOut).toContain(
      `__gtM.i(()=>import(\`./lazy.js\`),["${lazyId}"])`
    );

    const frHtml = emitted['_gt/headers/fr/index.html'];
    expect(frHtml).toContain('<html lang="fr">');
    expect(frHtml).toContain(
      '<title>Using <script type="module" src="/assets/entry.js"> tags</title>'
    );
    expect(frHtml).toContain(
      '<textarea><script type="module" src="/assets/entry.js"></script></textarea>'
    );
    expect(frHtml).toContain('<script type="importmap" nonce="csp-xyz">');
    expect(frHtml).toContain('<script nonce="csp-xyz">(function(){');
    expect(frHtml).toContain('/_gt/fr/');

    // Feed emitted assets straight into PR #3116's gt-edge handler!
    const assets: Record<string, string> = {
      '/assets/entry.js': entryOut,
      '/assets/twin.js': (
        bundle['assets/twin.js'] as unknown as { code: string }
      ).code,
      '/assets/lazy.js': (
        bundle['assets/lazy.js'] as unknown as { code: string }
      ).code,
      '/assets/logo.svg': (bundle['assets/logo.svg'] as { source: string })
        .source,
      '/assets/app.css': (bundle['assets/app.css'] as { source: string })
        .source,
      '/.vite/manifest.json': (
        bundle['.vite/manifest.json'] as { source: string }
      ).source,
      '/.vite/ssr-manifest.json': (
        bundle['.vite/ssr-manifest.json'] as { source: string }
      ).source,
      '/assets/entry.js.map': (
        bundle['assets/entry.js.map'] as { source: string }
      ).source,
      '/assets/private.txt': 'unlisted-secret',
      '/index.html': (bundle['index.html'] as { source: string }).source,
    };
    for (const [fileName, source] of Object.entries(emitted)) {
      assets[`/${fileName}`] = source;
    }
    const store = new MemoryAssetStore(assets);
    const manifest = await manifestFromStore(store);
    expect(manifest.publicAssets).toEqual([
      '/assets/app.css',
      '/assets/logo.svg',
    ]);
    const edge = createGTEdgeHandler({ manifest, store });

    // Private headers blocked with 404
    const blocked = await edge.handle(
      new Request('https://app.example/_gt/headers/manifest.json')
    );
    expect(blocked?.status).toBe(404);

    // Localized document served for fr cookie
    const frDoc = await edge.handle(
      new Request('https://app.example/', {
        headers: { cookie: `${manifest.cookieName}=fr`, accept: 'text/html' },
      })
    );
    expect(frDoc?.status).toBe(200);
    const frDocText = await frDoc!.text();
    expect(frDocText).toContain('<html lang="fr">');
    expect(frDocText).toContain('/_gt/fr/');

    // Localized chunk spliced on the fly
    const frHash = manifest.chunks['/assets/entry.js'].locales.fr.hash;
    const frChunk = await edge.handle(
      new Request(`https://app.example/_gt/fr/${frHash}/assets/entry.js`)
    );
    expect(frChunk?.status).toBe(200);
    expect(await frChunk?.text()).toContain(
      `const __gt=__gtM("${entryId}",["Bonjour"]);`
    );

    // Public Rollup-emitted asset resolved via new URL('./logo.svg', import.meta.url) redirects
    // to its canonical static URL, while sourcemaps and unlisted store files stay 404.
    const frLogo = await edge.handle(
      new Request(`https://app.example/_gt/fr/${frHash}/assets/logo.svg`)
    );
    expect(frLogo?.status).toBe(302);
    expect(frLogo?.headers.get('location')).toBe('/assets/logo.svg');
    expect(frLogo?.headers.get('cache-control')).toBe('public, no-cache');
    expect(
      (
        await edge.handle(
          new Request(
            `https://app.example/_gt/fr/${frHash}/assets/entry.js.map`
          )
        )
      )?.status
    ).toBe(404);
    expect(
      (
        await edge.handle(
          new Request(
            `https://app.example/_gt/fr/${frHash}/.vite/manifest.json`
          )
        )
      )?.status
    ).toBe(404);
    expect(
      (
        await edge.handle(
          new Request(
            `https://app.example/_gt/fr/${frHash}/.vite/ssr-manifest.json`
          )
        )
      )?.status
    ).toBe(404);
    expect(
      (
        await edge.handle(
          new Request(`https://app.example/_gt/fr/${frHash}/assets/private.txt`)
        )
      )?.status
    ).toBe(404);

    // /_gt/switch returns { chunks: { [id]: [...] } } with public, no-cache and $f fallback on broken translation
    const swRes = await edge.handle(
      new Request(`https://app.example/_gt/switch?locale=fr&chunks=${lazyId}`)
    );
    expect(swRes?.status).toBe(200);
    expect(swRes?.headers.get('cache-control')).toBe('public, no-cache');
    const swEtag1 = swRes?.headers.get('etag');
    expect(swEtag1).toBeTruthy();
    const swJson = (await swRes?.json()) as {
      chunks: Record<string, unknown[]>;
    };
    expect(swJson.chunks[lazyId][lazySorted.indexOf(hLazy)]).toBe(
      'Note paresseuse'
    );
    expect(swJson.chunks[lazyId][lazySorted.indexOf(hBroken)]).toEqual({
      $f: ['Hi ', ['name']],
    });

    // Japanese plural translation passed locale-aware validation and is present in /_gt/switch
    const jaRes = await edge.handle(
      new Request(`https://app.example/_gt/switch?locale=ja&chunks=${lazyId}`)
    );
    const jaJson = (await jaRes?.json()) as {
      chunks: Record<string, unknown[]>;
    };
    expect(jaJson.chunks[lazyId][lazySorted.indexOf(hJaPlural)]).toEqual([
      ['count', 'plural', { other: [0, ' 件'] }],
    ]);

    // A second build with edited French translation produces a new ETag and revalidates /_gt/switch
    fs.writeFileSync(
      path.join(dir, '_gt/fr.json'),
      JSON.stringify({
        [hTitle]: 'Salut',
        [hLazy]: 'Note mise à jour',
      })
    );
    const bundle2: SpliceBundle = {
      'assets/entry.js': {
        type: 'chunk',
        fileName: 'assets/entry.js',
        code: entryCode,
        imports: [],
        dynamicImports: ['assets/lazy.js'],
        referencedFiles: ['assets/logo.svg'],
        viteMetadata: {
          importedCss: new Set(['assets/app.css']),
        },
      } as unknown as SpliceBundle[string],
      'assets/twin.js': {
        type: 'chunk',
        fileName: 'assets/twin.js',
        code: twinCode,
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'assets/lazy.js': {
        type: 'chunk',
        fileName: 'assets/lazy.js',
        code: lazyCode,
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'index.html': {
        type: 'asset',
        fileName: 'index.html',
        source:
          '<!doctype html><html lang="en"><head><script type="module" src="/assets/entry.js"></script></head><body></body></html>',
      },
    };
    const emitted2: Record<string, string> = {};
    await emitSpliceBundle(
      {
        emitFile: ({ fileName, source }) => {
          emitted2[fileName] = source;
        },
      },
      bundle2,
      state,
      { base: '/' }
    );
    const assets2: Record<string, string> = {
      '/assets/entry.js': (
        bundle2['assets/entry.js'] as unknown as { code: string }
      ).code,
      '/assets/twin.js': (
        bundle2['assets/twin.js'] as unknown as { code: string }
      ).code,
      '/assets/lazy.js': (
        bundle2['assets/lazy.js'] as unknown as { code: string }
      ).code,
      '/index.html': (bundle2['index.html'] as { source: string }).source,
    };
    for (const [fileName, source] of Object.entries(emitted2)) {
      assets2[`/${fileName}`] = source;
    }
    const store2 = new MemoryAssetStore(assets2);
    const edge2 = createGTEdgeHandler({
      manifest: await manifestFromStore(store2),
      store: store2,
    });
    const swRes2 = await edge2.handle(
      new Request(`https://app.example/_gt/switch?locale=fr&chunks=${lazyId}`, {
        headers: { 'if-none-match': swEtag1! },
      })
    );
    expect(swRes2?.status).toBe(200);
    expect(swRes2?.headers.get('cache-control')).toBe('public, no-cache');
    expect(swRes2?.headers.get('etag')).not.toBe(swEtag1);
    const swJson2 = (await swRes2?.json()) as {
      chunks: Record<string, unknown[]>;
    };
    expect(swJson2.chunks[lazyId][lazySorted.indexOf(hLazy)]).toBe(
      'Note mise à jour'
    );
  });

  it('rejects circular static imports involving translated chunks', async () => {
    const dir = makeTempProject({ '_gt/fr.json': '{}' });
    const state = resolveSpliceConfig(
      makeGTConfig(path.join(dir, '_gt/[locale].json')),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    const hash = '1111111111111111';
    state.slots.set(hash, { hash, kind: 'tree', defaultValue: 'Hi' });
    state.chunkSlots.set('assets/a.js', [hash]);

    const bundle: SpliceBundle = {
      'assets/a.js': {
        type: 'chunk',
        fileName: 'assets/a.js',
        code: 'export const x = __gt[0];',
        imports: ['assets/b.js'],
      } as unknown as SpliceBundle[string],
      'assets/b.js': {
        type: 'chunk',
        fileName: 'assets/b.js',
        code: 'export const y = 1;',
        imports: ['assets/a.js'],
      } as unknown as SpliceBundle[string],
    };

    await expect(
      emitSpliceBundle({ emitFile: () => {} }, bundle, state, { base: '/' })
    ).rejects.toThrow('circular static import');
  });

  it('discovers module-relative new URL(..., import.meta.url) assets and worker chunks even when referencedFiles is absent', async () => {
    const dir = makeTempProject({
      '_gt/fr.json': JSON.stringify({ '1111111111111111': 'Bonjour' }),
    });
    const state = resolveSpliceConfig(
      makeGTConfig(path.join(dir, '_gt/[locale].json')),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    const hash = '1111111111111111';
    state.slots.set(hash, { hash, kind: 'tree', defaultValue: 'Hello' });
    state.chunkSlots.set('assets/entry.js', [hash]);

    const bundle: SpliceBundle = {
      'assets/entry.js': {
        type: 'chunk',
        fileName: 'assets/entry.js',
        code: [
          'export const label = __gt[0];',
          'export const svgUrl = new URL("../extra.svg", import.meta.url).href;',
          'export const wasmUrl = new URL("./engine.wasm?v=2#bin", import.meta.url);',
          'export const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });',
          'export const external = new URL("https://cdn.example/offsite.svg", import.meta.url);',
        ].join('\n'),
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'assets/worker.js': {
        type: 'chunk',
        fileName: 'assets/worker.js',
        code: 'self.postMessage("ready");',
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'extra.svg': {
        type: 'asset',
        fileName: 'extra.svg',
        source: '<svg/>',
      },
      'assets/engine.wasm': {
        type: 'asset',
        fileName: 'assets/engine.wasm',
        source: new Uint8Array([0, 97, 115, 109]),
      },
      'assets/unreferenced.txt': {
        type: 'asset',
        fileName: 'assets/unreferenced.txt',
        source: 'secret',
      },
      '.vite/manifest.json': {
        type: 'asset',
        fileName: '.vite/manifest.json',
        source: '{}',
      },
      'index.html': {
        type: 'asset',
        fileName: 'index.html',
        source:
          '<!doctype html><html lang="en"><head><script type="module" src="/assets/entry.js"></script></head><body></body></html>',
      },
    };

    const emitted: Record<string, string> = {};
    const { manifest } = await emitSpliceBundle(
      {
        emitFile: ({ fileName, source }) => {
          emitted[fileName] = source;
        },
      },
      bundle,
      state,
      { base: '/' }
    );

    expect(manifest.publicAssets).toEqual([
      '/assets/engine.wasm',
      '/assets/worker.js',
      '/extra.svg',
    ]);

    const assets: Record<string, string> = {
      '/assets/entry.js': (
        bundle['assets/entry.js'] as unknown as { code: string }
      ).code,
      '/assets/worker.js': (
        bundle['assets/worker.js'] as unknown as { code: string }
      ).code,
      '/extra.svg': '<svg/>',
      '/assets/engine.wasm': 'wasm',
      '/assets/unreferenced.txt': 'secret',
      '/.vite/manifest.json': '{}',
      '/index.html': (bundle['index.html'] as { source: string }).source,
    };
    for (const [fileName, source] of Object.entries(emitted)) {
      assets[`/${fileName}`] = source;
    }
    const edge = createGTEdgeHandler({
      manifest,
      store: new MemoryAssetStore(assets),
    });
    const frHash = manifest.chunks['/assets/entry.js'].locales.fr.hash;

    const svgRes = await edge.handle(
      new Request(`https://app.example/_gt/fr/${frHash}/extra.svg`)
    );
    expect(svgRes?.status).toBe(302);
    expect(svgRes?.headers.get('location')).toBe('/extra.svg');

    const wasmRes = await edge.handle(
      new Request(`https://app.example/_gt/fr/${frHash}/assets/engine.wasm?v=2`)
    );
    expect(wasmRes?.status).toBe(302);
    expect(wasmRes?.headers.get('location')).toBe('/assets/engine.wasm?v=2');

    const workerRes = await edge.handle(
      new Request(`https://app.example/_gt/fr/${frHash}/assets/worker.js`)
    );
    expect(workerRes?.status).toBe(302);
    expect(workerRes?.headers.get('location')).toBe('/assets/worker.js');

    expect(
      (
        await edge.handle(
          new Request(
            `https://app.example/_gt/fr/${frHash}/assets/unreferenced.txt`
          )
        )
      )?.status
    ).toBe(404);
    expect(
      (
        await edge.handle(
          new Request(
            `https://app.example/_gt/fr/${frHash}/.vite/manifest.json`
          )
        )
      )?.status
    ).toBe(404);
  });
});

describe('renderLiveSwitchScript runtime', () => {
  function bootRuntime(
    fetchImpl: (
      url: string
    ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>,
    overrides: Partial<Parameters<typeof renderLiveSwitchScript>[0]> = {},
    cookie = ''
  ) {
    const reload = vi.fn();
    const docEl = { lang: overrides.locale ?? 'en' };
    const sandbox: Record<string, unknown> = {
      window: {} as Record<string, unknown>,
      document: { cookie, documentElement: docEl },
      location: { reload },
      fetch: vi.fn(fetchImpl),
      Set,
      Promise,
      Array,
      Object,
      Error,
      encodeURIComponent,
      decodeURIComponent,
    };
    sandbox.window = sandbox;
    const script = renderLiveSwitchScript({
      locale: 'en',
      defaultLocale: 'en',
      cookieName: 'gt_locale',
      enableI18nCookieName: 'gt_enable_i18n',
      callee: '__gtM',
      switchPath: '/_gt/switch',
      maxBatch: 64,
      ...overrides,
    });
    vm.runInNewContext(script, sandbox);
    return {
      win: sandbox as {
        __gtM: ((id: string, ar: unknown[]) => unknown[]) & {
          i: (ld: () => Promise<unknown>, ids: string[]) => Promise<unknown>;
        };
        __gtLive: {
          s: (l: string) => Promise<void>;
          e: (b: boolean) => Promise<void>;
          r: (s: { locale: string; enableI18n: boolean }) => Promise<void>;
          u: (f: () => void) => () => void;
          v: () => number;
          c: () => string;
        };
        __gtL?: string;
      },
      fetchMock: sandbox.fetch as ReturnType<typeof vi.fn>,
      reload,
      docEl,
    };
  }

  it('mutates slots in place via /_gt/switch, caches reverse switches, pre-fetches lazy chunks, and rejects M.i on failure', async () => {
    let failLazy = false;
    const { win, fetchMock, docEl } = bootRuntime(async (url) => {
      const parsed = new URL(url, 'https://app.example');
      const locale = parsed.searchParams.get('locale');
      const ids = parsed.searchParams.get('chunks')!.split(',');
      if (failLazy && ids.includes('lazy1')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      const chunks: Record<string, unknown[]> = {};
      for (const id of ids) {
        if (id === 'entry1')
          chunks[id] = locale === 'fr' ? ['Bonjour'] : ['Hello'];
        if (id === 'lazy1')
          chunks[id] = locale === 'fr' ? ['Paresseux'] : ['Lazy'];
      }
      return { ok: true, status: 200, json: async () => ({ chunks }) };
    });

    const entrySlots = win.__gtM('entry1', ['Hello']);
    const ticks = vi.fn();
    win.__gtLive.u(ticks);

    // Live switch en -> fr
    await win.__gtLive.s('fr');
    expect(entrySlots).toEqual(['Bonjour']);
    expect(win.__gtLive.c()).toBe('fr');
    expect(docEl.lang).toBe('fr');
    expect(ticks).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Switch back fr -> en hits cache (0 fetches!)
    await win.__gtLive.s('en');
    expect(entrySlots).toEqual(['Hello']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Switch en -> fr again (cached!), then load lazy chunk with M.i failure -> rejects instead of freezing English
    await win.__gtLive.s('fr');
    failLazy = true;
    const loader = vi.fn(async () => ({ slots: win.__gtM('lazy1', ['Lazy']) }));
    await expect(win.__gtM.i(loader, ['lazy1'])).rejects.toThrow('switch 503');
    expect(loader).not.toHaveBeenCalled();

    // Retry M.i after network recovers -> pre-fetches French and patches slot array before module finishes
    failLazy = false;
    const loaded = (await win.__gtM.i(loader, ['lazy1'])) as {
      slots: unknown[];
    };
    expect(loaded.slots).toEqual(['Paresseux']);

    // Disable i18n -> restores default locale slots, re-enable -> restores fr
    await win.__gtLive.e(false);
    expect(entrySlots).toEqual(['Hello']);
    expect(loaded.slots).toEqual(['Lazy']);
    await win.__gtLive.e(true);
    expect(entrySlots).toEqual(['Bonjour']);
    expect(loaded.slots).toEqual(['Paresseux']);

    // Region-only update notifies subscribers without fetching or reloading
    const fetchesBeforeRegion = fetchMock.mock.calls.length;
    const ticksBeforeRegion = ticks.mock.calls.length;
    await (
      win.__gtLive.r as (s: {
        locale: string;
        region?: string;
        enableI18n: boolean;
      }) => Promise<void>
    )({ locale: 'fr', region: 'CA', enableI18n: true });
    expect(ticks.mock.calls.length).toBe(ticksBeforeRegion + 1);
    expect(fetchMock.mock.calls.length).toBe(fetchesBeforeRegion);
  });

  it('waits to patch lazy slots when the locale switches while M.i is downloading', async () => {
    let releaseLazyFetch!: () => void;
    const lazyFetchReady = new Promise<void>((resolve) => {
      releaseLazyFetch = resolve;
    });
    let lazyFetchStarted = false;

    const { win, fetchMock } = bootRuntime(async (url) => {
      const parsed = new URL(url, 'https://app.example');
      const locale = parsed.searchParams.get('locale');
      const ids = parsed.searchParams.get('chunks')!.split(',');
      if (ids.includes('lazy1')) {
        lazyFetchStarted = true;
        await lazyFetchReady;
      }
      const chunks: Record<string, unknown[]> = {};
      for (const id of ids) {
        if (id === 'entry1')
          chunks[id] = locale === 'fr' ? ['Bonjour'] : ['Hello'];
        if (id === 'lazy1')
          chunks[id] = locale === 'fr' ? ['Paresseux'] : ['Lazy'];
      }
      return { ok: true, status: 200, json: async () => ({ chunks }) };
    });

    win.__gtM('entry1', ['Hello']);

    let releaseImport!: () => void;
    const importReady = new Promise<void>((resolve) => {
      releaseImport = resolve;
    });

    // Start lazy import while cur === 'en' (initial locale)
    let resolvedSlots: unknown[] | undefined;
    const importPromise = win.__gtM
      .i(async () => {
        await importReady;
        return { slots: win.__gtM('lazy1', ['Lazy']) };
      }, ['lazy1'])
      .then((mod) => {
        resolvedSlots = [...(mod as { slots: unknown[] }).slots];
        return mod;
      });

    // Switch to French while the lazy chunk download is still in flight
    await win.__gtLive.s('fr');

    // Now the lazy chunk finishes downloading and registers its English slots
    releaseImport();
    await new Promise((resolve) => setTimeout(resolve, 10));

    // M.i must NOT resolve yet with untranslated English slots while /_gt/switch is in flight
    expect(lazyFetchStarted).toBe(true);
    expect(resolvedSlots).toBeUndefined();

    // Once /_gt/switch finishes, M.i resolves with French slots already patched in place
    releaseLazyFetch();
    const mod = (await importPromise) as { slots: unknown[] };
    expect(resolvedSlots).toEqual(['Paresseux']);
    expect(mod.slots).toEqual(['Paresseux']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
