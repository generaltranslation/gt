import fs from 'node:fs';
import path from 'node:path';
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';
import { describe, expect, it } from 'vitest';
import { extractFromVueSource } from './testVueCompiler.js';

describe('Vue script extraction', () => {
  it('extracts native trees with configured tags, scoped helpers and awaited getGT aliases', async () => {
    const result = await extractInlineScript({
      script: `import { getGT as get, msg, plural as p, t as wrong, useMessages } from 'gt-vue';
        import * as gt from 'gt-vue';
        const t = await get();
        const translate = t;
        const save = t({ context: 'button', maxChars: 12, requiresReview: true });
        save\`Hi \${{ name }}\`;
        msg\`\${p({ count }, { one: 'File', other: 'Files' })}\`;
        const m = useMessages();
        m(msg('Literal'));
        m('Render only');
        wrong\`Not exported\`;
        { const translate = String; translate\`Shadowed\`; }`,
      template:
        '<div :title="save`Title`">{{ translate`Total: ${gt.num({ price })}` }}</div>',
    });
    expect(result.errors).toEqual([]);
    expect(result.results.map(({ source }) => source)).toEqual([
      ['Hi ', ['name']],
      [['count', 'plural', { one: 'File', other: 'Files' }]],
      'Literal',
      'Title',
      ['Total: ', ['price', 'number']],
    ]);
    for (const index of [0, 3]) {
      expect(result.results[index]).toMatchObject({
        dataFormat: 'MESSAGE_TREE',
        metadata: { context: 'button', maxChars: 12, requiresReview: true },
      });
    }
  });

  it('matches runtime hashes for stored named values and gt-i18n helpers', async () => {
    const result = await extractInlineScript({
      script: `import { msg } from 'gt-vue';
        import { num as fmt, msg as other } from 'gt-i18n';
        const cost = { cost: 3 };
        const saved = cost;
        msg\`Total: \${cost}\`;
        msg\`Total: \${fmt({ cost: 3 })}\`;
        other\`Not a Vue message\`;`,
      template: '{{ msg`Total: ${fmt(saved)}` }}',
    });
    expect(result.errors).toEqual([]);
    expect(result.results.map(({ metadata }) => metadata.hash)).toEqual([
      'b70945b595d89c80',
      '858935f2e71f9a93',
      '858935f2e71f9a93',
    ]);
  });

  it('keeps a named variable after reading its primitive value', async () => {
    const result = await extractInlineScript({
      script: `import { msg, num } from 'gt-vue';
        const cost = { cost: 3 };
        const amount = cost.cost;`,
      template: '{{ msg`Total: ${num(cost)}` }}',
    });
    expect(result.errors).toEqual([]);
    expect(result.results.map(({ metadata }) => metadata.hash)).toEqual([
      '858935f2e71f9a93',
    ]);
  });

  it('recognizes gt-i18n namespace helpers but not its message tags', async () => {
    const result = await extractInlineScript({
      script: `import { msg } from 'gt-vue';
        import * as fmt from 'gt-i18n';
        const cost = { cost: 3 };
        msg\`Total: \${fmt.num(cost)}\`;
        fmt.msg\`Not a Vue message\`;`,
      template: '{{ msg`Total: ${fmt.num(cost)}` }} {{ fmt.t`Not a Vue tag` }}',
    });
    expect(result.errors).toEqual([]);
    expect(result.results.map(({ metadata }) => metadata.hash)).toEqual([
      '858935f2e71f9a93',
      '858935f2e71f9a93',
    ]);
  });

  it.each([
    `<script setup>
       import { ref } from 'vue';
       import { useGT, num } from 'gt-vue';
       const t = useGT();
       const cost = ref({ cost: 3 });
     </script>`,
    `<script>
       import { useGT, num } from 'gt-vue';
       export default { setup() {
         const t = useGT();
         const cost = { cost: 3 };
         if (discount) return { t, num, cost: { cost: 2 } };
         return { t, num, cost };
       } };
     </script>`,
  ])(
    'preserves the named value exposed to the template: %s',
    async (script) => {
      const result = await extractFromVueSource(
        script + '<template>{{ t`Total: ${num(cost)}` }}</template>',
        fixturePath('inline-script-matrix.vue')
      );
      expect(result.errors).toEqual([]);
      expect(result.results.map(({ metadata }) => metadata.hash)).toEqual([
        '858935f2e71f9a93',
      ]);
    }
  );

  it.each([
    `<script setup>
       import { ref } from 'vue';
       import { msg, num } from 'gt-vue';
       const cost = ref({ cost: 3 });
       cost.value = { tax: 1 };
     </script>`,
    `<script>
       import { msg, num } from 'gt-vue';
       export default { setup() {
         if (discount) return { msg, num, cost: { tax: 1 } };
         return { msg, num, cost: { cost: 3 } };
       } };
     </script>`,
  ])('rejects uncertain template variable names: %s', async (script) => {
    const result = await extractFromVueSource(
      script + '<template>{{ msg`Total: ${num(cost)}` }}</template>',
      fixturePath('inline-script-matrix.vue')
    );
    expect(result.results).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining('inline')]);
  });

  it('keeps unrelated and shadowed helpers ordinary', async () => {
    const result = await extractInlineScript({
      script: `import { msg } from 'gt-vue';
        import { num as fmt } from 'gt-i18n';
        import { num as ordinary } from 'other';
        const cost = { cost: 3 };
        function local(cost, fmt) { return msg\`Total: \${fmt(cost)}\`; }
        msg\`Total: \${ordinary(3)}\`;`,
      template: '<p v-for="cost in values">{{ msg`Total: ${cost}` }}</p>',
    });
    expect(result.errors).toEqual([]);
    expect(result.results.map(({ source }) => source)).toEqual(
      Array(3).fill(['Total: ', ['_gt_1']])
    );
  });

  it.each([
    'const cost = { ...data };',
    "import { num as fmt } from 'gt-i18n'; const cost = fmt({ cost: 3 });",
    'const cost = { cost: 3 }; cost.tax = 1;',
    'const cost = { cost: 3 }; delete cost.cost;',
    'const cost = { cost: 3 }; [cost.cost] = values;',
    'const cost = { cost: 3 }; change(cost);',
    'let cost = { cost: 3 }; cost = { tax: 1 };',
  ])(
    'rejects ambiguous stored objects without guessing a hash: %s',
    async (declaration) => {
      const result = await extractInlineScript({
        script: `import { msg } from 'gt-vue';
        ${declaration}
        msg\`Total: \${cost}\`;`,
      });
      expect(result.results).toEqual([]);
      expect(result.errors).toEqual([expect.stringContaining('inline')]);
    }
  );

  it('diagnoses a dynamic configuration once per tag without registering the options as content', async () => {
    const output = await extractInlineScript({
      script:
        "import { msg } from 'gt-vue'; import * as gt from 'gt-vue'; msg('invalid')`Script`;",
      template: '{{ gt.msg(options)`Template` }} {{ gt.t`Not exported` }}',
    });
    expect(output.results).toEqual([]);
    expect(output.errors).toEqual([
      expect.stringContaining('gt-vue message'),
      expect.stringContaining('gt-vue message'),
    ]);
  });

  describe('fixtures', () => {
    it('resolves typed translation tags and safe binding flows', async () => {
      const result = await extractFixture('script-static.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'AB',
        'Typed context',
        'Deferred message',
        'Direct hook call',
        'Non-null call',
        'Assigned hook result',
        'Array destructured hook result',
        'Object destructured hook result',
        'Typed component alias',
        'Digit component alias',
      ]);
      expect(
        result.results.find(({ source }) => source === 'Typed context')
          ?.metadata
      ).toMatchObject({ context: 'typed' });
      expect(
        result.results.find(({ source }) => source === 'Deferred message')
          ?.metadata
      ).toMatchObject({ context: 'deferred' });
      expect(result.results.map(({ source }) => source)).not.toContain(
        'Not a GT message'
      );
    });

    it('supports ESM namespaces and their component aliases', async () => {
      const result = await extractFixture('script-namespace.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'Namespace hook',
        'Namespace message',
        'Computed namespace hook',
        'Computed namespace message',
        'Namespace alias component',
        'Namespace component',
      ]);
    });

    it('ports applicable React alias, scope, wrapper, and call-form cases', async () => {
      const result = await extractFixture('script-react-parity.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'Hello, Vue parity',
        'Aliased msg',
        'Wrapped direct hook call',
        'Object assignment flow',
        'Array assignment flow',
        'Wrapped component alias',
      ]);
      expect(result.results.map(({ source }) => source)).not.toEqual(
        expect.arrayContaining([
          'Shadowed local binding',
          'Shadowed parameter binding',
          'Reassigned alias',
        ])
      );
    });

    it('diagnoses dynamic calls without following unsupported callbacks', async () => {
      const result = await extractFixture('script-react-parity-dynamic.vue');

      expect(result.errors).toHaveLength(3);
      expect(result.errors[0]).toContain('gt-vue message');
      expect(result.errors[1]).toContain('gt-vue message');
      expect(result.errors[2]).toContain(
        'Could not statically resolve possible gt-vue string function alias'
      );
      expect(result.results.map(({ source }) => source)).toEqual([
        'Optional direct msg',
      ]);
    });

    it('shares imports between normal script and script setup', async () => {
      const result = await extractFixture('script-cross-block.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'Cross-block script call',
        'Cross-block component',
        'Cross-block template call',
      ]);
    });

    it('exposes direct, spread, and concise Options API setup returns', async () => {
      const files = [
        'options-direct-return.vue',
        'options-spread-return.vue',
        'options-concise-return.vue',
      ];
      const results = await Promise.all(files.map(extractFixture));

      expect(results.flatMap(({ errors }) => errors)).toEqual([]);
      expect(
        results.flatMap(({ results: entries }) =>
          entries.map(({ source }) => source)
        )
      ).toEqual([
        'Direct setup return',
        'Spread setup return',
        'Concise setup return',
      ]);
    });

    it('follows a secondary defineComponent alias', async () => {
      const result = await extractFixture('options-define-alias.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'Aliased defineComponent',
      ]);
    });

    it('ports React-style aliases through an Options API object', async () => {
      const result = await extractFixture('options-react-parity.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'Options registered alias',
        'Options returned alias',
      ]);
    });

    it('accepts TypeScript decorators supported by Vue', async () => {
      const result = await extractFixture('script-decorators.vue');

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual([
        'Decorated script',
      ]);
    });

    it('supports static CommonJS and TypeScript import-equals forms', async () => {
      const results = await Promise.all([
        extractFixture('script-commonjs.cjs'),
        extractFixture('script-commonjs.cts'),
      ]);

      expect(results.flatMap(({ errors }) => errors)).toEqual([]);
      expect(
        results.flatMap(({ results: entries }) =>
          entries.map(({ source }) => source)
        )
      ).toEqual([
        'CommonJS message',
        'CommonJS translation',
        'CTS namespace message',
        'CTS namespace translation',
      ]);
    });
  });

  type ScriptMatrixCase = {
    name: string;
    script: string;
    sources: string[];
    template?: string;
  };

  const positiveScriptCases: ScriptMatrixCase[] = [
    {
      name: 'direct msg call',
      script: `import { msg } from 'gt-vue'; msg('Direct msg');`,
      sources: ['Direct msg'],
    },
    {
      name: 'aliased msg import',
      script: `import { msg as message } from 'gt-vue'; message('Import alias');`,
      sources: ['Import alias'],
    },
    {
      name: 'useGT result',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); t\`Hook result\`;`,
      sources: ['Hook result'],
    },
    {
      name: 'aliased useGT import',
      script: `import { useGT as createTranslator } from 'gt-vue'; const t = createTranslator(); t\`Hook import alias\`;`,
      sources: ['Hook import alias'],
    },
    {
      name: 'hook function alias',
      script: `import { useGT } from 'gt-vue'; const hook = useGT; const t = hook(); t\`Hook function alias\`;`,
      sources: ['Hook function alias'],
    },
    {
      name: 'deep translator aliases',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); const a = t; const b = a; const c = b; c\`Deep alias\`;`,
      sources: ['Deep alias'],
    },
    {
      name: 'useMessages literal',
      script: `import { useMessages } from 'gt-vue'; const m = useMessages(); m('Messages literal');`,
      sources: [],
    },
    {
      name: 'useMessages const identifier',
      script: `import { useMessages } from 'gt-vue'; const m = useMessages(); const title = 'Messages identifier'; m(title);`,
      sources: [],
    },
    {
      name: 'namespace msg call',
      script: `import * as GT from 'gt-vue'; GT.msg('Namespace msg');`,
      sources: ['Namespace msg'],
    },
    {
      name: 'computed namespace msg call',
      script: `import * as GT from 'gt-vue'; GT['msg']('Computed namespace msg');`,
      sources: ['Computed namespace msg'],
    },
    {
      name: 'namespace hook call',
      script: `import * as GT from 'gt-vue'; GT.useGT()\`Namespace hook call\`;`,
      sources: ['Namespace hook call'],
    },
    {
      name: 'direct hook-result call',
      script: `import { useGT } from 'gt-vue'; useGT()\`Direct hook-result call\`;`,
      sources: ['Direct hook-result call'],
    },
    {
      name: 'non-null translator call',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); t!\`Non-null translator\`;`,
      sources: ['Non-null translator'],
    },
    {
      name: 'type-cast translator call',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); (t as typeof t)\`Type-cast translator\`;`,
      sources: ['Type-cast translator'],
    },
    {
      name: 'satisfies-wrapped translator call',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); (t satisfies typeof t)\`Satisfies translator\`;`,
      sources: ['Satisfies translator'],
    },
    {
      name: 'single late assignment',
      script: `import { useGT } from 'gt-vue'; let t; t = useGT(); t\`Late assignment\`;`,
      sources: ['Late assignment'],
    },
    {
      name: 'object destructuring declaration',
      script: `import { useGT } from 'gt-vue'; const { t } = { t: useGT() }; t\`Object declaration\`;`,
      sources: ['Object declaration'],
    },
    {
      name: 'array destructuring declaration',
      script: `import { useGT } from 'gt-vue'; const [t] = [useGT()]; t\`Array declaration\`;`,
      sources: ['Array declaration'],
    },
    {
      name: 'object destructuring assignment',
      script: `import { useGT } from 'gt-vue'; let t; ({ t } = { t: useGT() }); t\`Object assignment\`;`,
      sources: ['Object assignment'],
    },
    {
      name: 'array destructuring assignment',
      script: `import { useGT } from 'gt-vue'; let t; [t] = [useGT()]; t\`Array assignment\`;`,
      sources: ['Array assignment'],
    },
    {
      name: 'type-wrapped component alias',
      script: `import { T as SourceT } from 'gt-vue'; const LocalT = (SourceT as typeof SourceT)!;`,
      template: '<LocalT>Wrapped component</LocalT>',
      sources: ['Wrapped component'],
    },
    {
      name: 'digit-normalized component alias',
      script: `import { T as T2 } from 'gt-vue';`,
      template: '<t-2>Digit component</t-2>',
      sources: ['Digit component'],
    },
    {
      name: 'namespace component',
      script: `import * as GT from 'gt-vue';`,
      template: '<GT.T>Namespace component matrix</GT.T>',
      sources: ['Namespace component matrix'],
    },
  ];

  const ignoredScriptCases: ScriptMatrixCase[] = [
    {
      name: 'lexically shadowed msg import',
      script: `import { msg } from 'gt-vue'; { const msg = String; msg('Local shadow'); }`,
      sources: [],
    },
    {
      name: 'parameter-shadowed msg import',
      script: `import { msg } from 'gt-vue'; function run(msg: typeof String) { msg('Parameter shadow'); } void run;`,
      sources: [],
    },
    {
      name: 'reassigned callback alias',
      script: `import { msg } from 'gt-vue'; let callback = msg; callback = String; callback\`Reassigned callback\`;`,
      sources: [],
    },
    {
      name: 'unrelated same-named function',
      script: `const useGT = () => String; useGT()\`Unrelated function\`;`,
      sources: [],
    },
    {
      name: 'type-only import',
      script: `import type { GT } from 'gt-vue'; const t = null as unknown as GT; t\`Type-only import\`;`,
      sources: [],
    },
    {
      name: 'translator passed as callback',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); function helper(translator: typeof t) { translator\`Passed callback\`; } helper(t);`,
      sources: ['Passed callback'],
    },
    {
      name: 'dynamic useMessages input',
      script: `import { useMessages } from 'gt-vue'; const m = useMessages(); const value = String(Date.now()); m(value);`,
      sources: [],
    },
    {
      name: 'same exports from another package',
      script: `import { msg, useGT } from 'another-package'; msg('Other msg'); useGT()\`Other hook\`;`,
      sources: [],
    },
  ];

  const diagnosticScriptCases: Array<
    ScriptMatrixCase & { diagnostic: string }
  > = [
    {
      name: 'legacy t call',
      script: `import { useGT } from 'gt-vue'; const t = useGT(); t('Legacy', { $context: 'old' });`,
      sources: [],
      diagnostic: 'Found legacy gt-vue t() call',
    },
    {
      name: 'dynamic msg source',
      script: `import { msg } from 'gt-vue'; const value = String(Date.now()); msg(value);`,
      sources: [],
      diagnostic: 'non-literal gt-vue msg() call',
    },
  ];

  describe('parity matrix', () => {
    it.each(positiveScriptCases)('$name', async (testCase) => {
      const result = await extractInlineScript(testCase);

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual(
        testCase.sources
      );
    });

    it.each(ignoredScriptCases)('$name', async (testCase) => {
      const result = await extractInlineScript(testCase);

      expect(result.errors).toEqual([]);
      expect(result.results.map(({ source }) => source)).toEqual(
        testCase.sources
      );
    });

    it.each(diagnosticScriptCases)('$name', async (testCase) => {
      const result = await extractInlineScript(testCase);

      expect(result.results.map(({ source }) => source)).toEqual(
        testCase.sources
      );
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain(testCase.diagnostic);
    });

    it('diagnoses a call before a late assignment and extracts the later call', async () => {
      const result = await extractInlineScript({
        script: `import { useGT } from 'gt-vue'; let t; t\`Before assignment\`; t = useGT(); t\`After unsafe assignment\`;`,
      });

      expect(result.results.map(({ source }) => source)).toEqual([
        'After unsafe assignment',
      ]);
      expect(result.errors).toHaveLength(1);
      expect(result.errors).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            'Could not statically resolve possible gt-vue string function alias'
          ),
        ])
      );
    });

    it('fails closed for a conditional translator selection', async () => {
      const result = await extractInlineScript({
        script: `import { useGT } from 'gt-vue'; const t = useGT(); const callback = Date.now() > 0 ? t : String; callback\`Conditional callback\`;`,
      });

      expect(result.results).toEqual([]);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain(
        'Could not statically resolve possible gt-vue string function alias'
      );
    });
  });

  async function extractFixture(name: string) {
    const file = fixturePath(name);
    return extractFromVueSource(fs.readFileSync(file, 'utf8'), file, {
      projectRoot: path.dirname(file),
    });
  }

  function fixturePath(name: string): string {
    return path.join(__dirname, 'fixtures', name);
  }

  async function extractInlineScript(
    testCase: Pick<ScriptMatrixCase, 'script' | 'template'>
  ) {
    const file = path.join(__dirname, 'fixtures', 'inline-script-matrix.vue');
    const source = `<script setup lang="ts">\n${testCase.script}\n</script>\n${
      testCase.template ? `<template>${testCase.template}</template>` : ''
    }`;
    return extractFromVueSource(source, file, {
      projectRoot: path.dirname(file),
    });
  }
});

describe('Vue script extraction audit cases', () => {
  type AuditCase = {
    extension?: string;
    name: string;
    source: string;
    sources: string[];
  };

  const positiveCases: AuditCase[] = [
    {
      name: 'mixed type and aliased value imports',
      source: setup(
        `import { type GT, msg as defineMessage } from 'gt-vue';
       void (null as GT | null);
       defineMessage('Mixed import');`
      ),
      sources: ['Mixed import'],
    },
    {
      name: 'string-named ESM import',
      source: setup(
        `import { 'msg' as defineMessage } from 'gt-vue';
       defineMessage('String named import');`
      ),
      sources: ['String named import'],
    },
    {
      name: 'nested translator destructuring',
      source: setup(
        `import { useGT } from 'gt-vue';
       const { nested: { translate } } = { nested: { translate: useGT() } };
       translate\`Nested translator\`;`
      ),
      sources: ['Nested translator'],
    },
    {
      name: 'object destructuring default translator',
      source: setup(
        `import { useGT } from 'gt-vue';
       const { translate = useGT() } = {};
       translate\`Object default translator\`;`
      ),
      sources: ['Object default translator'],
    },
    {
      name: 'array destructuring default translator',
      source: setup(
        `import { useGT } from 'gt-vue';
       const [translate = useGT()] = [];
       translate\`Array default translator\`;`
      ),
      sources: ['Array default translator'],
    },
    {
      name: 'object translator default for explicit undefined',
      source: setup(
        `import { useGT } from 'gt-vue';
       const { translate = useGT() } = { translate: undefined };
       translate\`Object explicit undefined translator\`;`
      ),
      sources: ['Object explicit undefined translator'],
    },
    {
      name: 'array translator default for void value',
      source: setup(
        `import { useGT } from 'gt-vue';
       const [translate = useGT()] = [void 0];
       translate\`Array void translator\`;`
      ),
      sources: ['Array void translator'],
    },
    {
      name: 'object assignment default translator',
      source: setup(
        `import { useGT } from 'gt-vue';
       let translate;
       ({ translate = useGT() } = {});
       translate\`Object assignment default\`;`
      ),
      sources: ['Object assignment default'],
    },
    {
      name: 'array assignment default translator',
      source: setup(
        `import { useGT } from 'gt-vue';
       let translate;
       [translate = useGT()] = [];
       translate\`Array assignment default\`;`
      ),
      sources: ['Array assignment default'],
    },
    {
      name: 'optional namespace member call',
      source: setup(
        `import * as GT from 'gt-vue';
       GT?.msg?.('Optional namespace member');`
      ),
      sources: ['Optional namespace member'],
    },
    {
      name: 'statically computed namespace member call in a template',
      source: setup(
        `import * as GT from 'gt-vue';
       const key = 'msg';`,
        `{{ GT[key]('Computed namespace member') }} {{ GT['m' + 'sg']('Concatenated namespace member') }}`
      ),
      sources: ['Computed namespace member', 'Concatenated namespace member'],
    },
    {
      extension: '.cjs',
      name: 'direct CommonJS member hook chain',
      source: `require('gt-vue').useGT()\`Direct require chain\`;`,
      sources: ['Direct require chain'],
    },
    {
      extension: '.cjs',
      name: 'computed CommonJS destructuring import',
      source: `const { ['msg']: defineMessage } = require('gt-vue');
             defineMessage('Computed require import');`,
      sources: ['Computed require import'],
    },
    {
      extension: '.cts',
      name: 'TypeScript import-equals member alias',
      source: `import GT = require('gt-vue');
             const defineMessage = GT.msg;
             defineMessage('Import equals alias');`,
      sources: ['Import equals alias'],
    },
    {
      name: 'TypeScript parameter decorator',
      source: setup(
        `import { msg } from 'gt-vue';
       function decorate(..._args: unknown[]) {}
       class Example { method(@decorate value: string) { return value; } }
       msg('Parameter decorator');`
      ),
      sources: ['Parameter decorator'],
    },
    {
      name: 'reverse cross-block import visibility',
      source: `<script>
      const t = useGT();
      t\`Reverse cross-block import\`;
      export default {};
    </script>
    <script setup>import { useGT } from 'gt-vue';</script>
    <template><p>Valid</p></template>`,
      sources: ['Reverse cross-block import'],
    },
    {
      name: 'normal-script alias used by script setup',
      source: `<script>
      import { useGT } from 'gt-vue';
      const createTranslator = useGT;
      export { createTranslator };
    </script>
    <script setup>
      const t = createTranslator();
      t\`Cross-block hook alias\`;
    </script>`,
      sources: ['Cross-block hook alias'],
    },
    {
      name: 'static setup identifier passed to useMessages in template',
      source: setup(
        `import { useMessages } from 'gt-vue';
       const messages = useMessages();
       const title = 'Template static messages';`,
        `{{ messages(title) }}`
      ),
      sources: [],
    },
    {
      name: 'computed Options API component registration',
      source: options(
        `import { T } from 'gt-vue';
       export default { components: { ['LocalT']: T } };`,
        `<LocalT>Computed component registration</LocalT>`
      ),
      sources: ['Computed component registration'],
    },
    {
      name: 'consistent multiple Options API setup returns',
      source: options(
        `import { useGT } from 'gt-vue';
       export default {
         setup() {
           const translate = useGT();
           if (Math.random() > 0.5) return { translate };
           return { translate };
         },
       };`,
        `{{ translate\`Consistent setup returns\` }}`
      ),
      sources: ['Consistent setup returns'],
    },
    {
      name: 'Options API returned static useMessages source',
      source: options(
        `import { useMessages } from 'gt-vue';
       export default {
         setup() {
           const messages = useMessages();
           const title = 'Options static messages';
           return { messages, title };
         },
       };`,
        `{{ messages(title) }}`
      ),
      sources: [],
    },
    {
      name: 'async concise Options API setup',
      source: options(
        `import { useGT } from 'gt-vue';
       export default { setup: async () => ({ t: useGT() }) };`,
        `{{ t\`Async concise setup\` }}`
      ),
      sources: ['Async concise setup'],
    },
    {
      name: 'computed Options API setup key',
      source: options(
        `import { useGT } from 'gt-vue';
       export default { ['setup']: () => ({ t: useGT() }) };`,
        `{{ t\`Computed setup key\` }}`
      ),
      sources: ['Computed setup key'],
    },
    {
      extension: '.mjs',
      name: 'standalone mjs extraction',
      source: `import { msg } from 'gt-vue'; msg('MJS source');`,
      sources: ['MJS source'],
    },
    {
      extension: '.mts',
      name: 'standalone mts extraction',
      source: `import { msg } from 'gt-vue'; msg('MTS source');`,
      sources: ['MTS source'],
    },
    {
      name: 'unquoted TypeScript SFC language',
      source: `<script setup lang=ts>
      import { useGT } from 'gt-vue';
      const t = useGT();
    </script>
    <template><Card v-slot="{ value = t!\`Unquoted TypeScript\` }" /></template>`,
      sources: ['Unquoted TypeScript'],
    },
    {
      name: 'unquoted TSX SFC language',
      source: `<script setup lang=tsx>
      import { useGT } from 'gt-vue';
      const t = useGT();
    </script>
    <template><Card v-slot="{ value = t!\`Unquoted TSX\` }" /></template>`,
      sources: ['Unquoted TSX'],
    },
    {
      name: 'uppercase unquoted TypeScript language value',
      source: `<script setup lang = TS>
      import { useGT } from 'gt-vue';
      const t = useGT();
    </script>
    <template><Card v-slot="{ value = t!\`Uppercase TypeScript\` }" /></template>`,
      sources: ['Uppercase TypeScript'],
    },
    {
      name: 'mixed-case quoted TSX language value',
      source: `<script setup lang = 'TsX'>
      import { useGT } from 'gt-vue';
      const t = useGT();
    </script>
    <template><Card v-slot="{ value = t!\`Mixed-case TSX\` }" /></template>`,
      sources: ['Mixed-case TSX'],
    },
  ];

  const ignoredCases: AuditCase[] = [
    {
      name: 'object default bypassed by supplied non-GT value',
      source: setup(
        `import { useGT } from 'gt-vue';
       const { translate = useGT() } = { translate: String };
       translate\`Supplied object value\`;`
      ),
      sources: [],
    },
    {
      name: 'array default bypassed by supplied non-GT value',
      source: setup(
        `import { useGT } from 'gt-vue';
       const [translate = useGT()] = [String];
       translate\`Supplied array value\`;`
      ),
      sources: [],
    },
    {
      name: 'script-setup local shadows normal-script alias',
      source: `<script>
      import { msg } from 'gt-vue';
      const defineMessage = msg;
      export { defineMessage };
    </script>
    <script setup>
      const defineMessage = String;
      defineMessage('Cross-block shadow');
    </script>`,
      sources: [],
    },
    {
      extension: '.cjs',
      name: 'shadowed CommonJS require',
      source: `function run(require) {
      const { msg } = require('gt-vue');
      msg('Shadowed require');
    }
    void run;`,
      sources: [],
    },
    {
      name: 'default gt-vue import',
      source: setup(
        `import GT from 'gt-vue';
       GT.msg('Default import');`
      ),
      sources: [],
    },
    {
      name: 'multiple late assignments',
      source: setup(
        `import { useGT } from 'gt-vue';
       let translate;
       translate = useGT();
       translate = String;
       translate\`Multiple assignments\`;`
      ),
      sources: [],
    },
  ];

  const diagnosticCases: Array<AuditCase & { diagnostic: string }> = [
    {
      name: 'dynamic gt-vue import',
      source: setup(
        `const load = async () => {
         const GT = await import('gt-vue');
         GT.msg('Dynamic import');
       };
       void load;`
      ),
      sources: [],
      diagnostic: 'possible gt-vue string function alias',
    },
    {
      name: 'Options API setup may fall through without returning bindings',
      source: options(
        `import { useGT } from 'gt-vue';
       export default {
         setup() {
           if (Math.random() > 0.5) return { translate: useGT() };
         },
       };`,
        `{{ translate\`Fallthrough return\` }}`
      ),
      sources: [],
      diagnostic:
        'Could not statically resolve consistent Options API setup returns',
    },
    {
      name: 'inconsistent Options API setup return values',
      source: options(
        `import { useGT } from 'gt-vue';
       export default {
         setup() {
           if (Math.random() > 0.5) return { translate: useGT() };
           return { translate: String };
         },
       };`,
        `{{ translate\`Inconsistent return\` }}`
      ),
      sources: [],
      diagnostic:
        'Could not statically resolve consistent Options API setup returns',
    },
    {
      name: 'Options API setup key absent from one return',
      source: options(
        `import { useGT } from 'gt-vue';
       export default {
         setup() {
           if (Math.random() > 0.5) return { translate: useGT() };
           return {};
         },
       };`,
        `{{ translate\`Missing return key\` }}`
      ),
      sources: [],
      diagnostic:
        'Could not statically resolve consistent Options API setup returns',
    },
    {
      name: 'dynamic computed Options API component key',
      source: options(
        `import { T } from 'gt-vue';
       const key = String(Date.now());
       export default { components: { [key]: T } };`,
        `<LocalT>Dynamic registration key</LocalT>`
      ),
      sources: [],
      diagnostic: 'Could not statically resolve the Vue Options API components',
    },
    {
      name: 'msg without arguments',
      source: setup(`import { msg } from 'gt-vue'; msg();`),
      sources: [],
      diagnostic: 'non-literal gt-vue msg() call',
    },
    {
      name: 'nested dynamic destructured source',
      source: setup(
        `import { msg } from 'gt-vue';
       const { nested: { title } } = { nested: { title: String(Date.now()) } };
       msg(title);`
      ),
      sources: [],
      diagnostic: 'non-literal gt-vue msg() call',
    },
  ];

  it.each(positiveCases)('$name', async (testCase) => {
    assertVueValid(testCase);
    const output = await extractCase(testCase);

    expect(output.errors).toEqual([]);
    expect(output.results.map((result) => result.source)).toEqual(
      testCase.sources
    );
  });

  it.each(ignoredCases)('$name', async (testCase) => {
    assertVueValid(testCase);
    const output = await extractCase(testCase);

    expect(output.errors).toEqual([]);
    expect(output.results.map((result) => result.source)).toEqual(
      testCase.sources
    );
  });

  it.each(diagnosticCases)('$name', async (testCase) => {
    assertVueValid(testCase);
    const output = await extractCase(testCase);

    expect(output.results.map((result) => result.source)).toEqual(
      testCase.sources
    );
    expect(output.errors).toHaveLength(1);
    expect(output.errors[0]).toContain(testCase.diagnostic);
  });

  it('reports a malformed script exactly once', async () => {
    const output = await extractFromVueSource(
      `<script setup>import { msg } from 'gt-vue'; msg(</script>`,
      '/fixtures/Malformed.vue',
      { projectRoot: '/fixtures' }
    );

    expect(output.results).toEqual([]);
    expect(output.errors).toHaveLength(1);
    expect(output.errors[0]).toContain('Could not parse a gt-vue script block');
  });

  function setup(script: string, template = ''): string {
    return `<script setup lang="ts">${script}</script>${template ? `<template>${template}</template>` : ''}`;
  }

  function options(script: string, template: string): string {
    return `<script lang="ts">${script}</script><template>${template}</template>`;
  }

  async function extractCase(testCase: AuditCase) {
    const extension = testCase.extension ?? '.vue';
    return extractFromVueSource(
      testCase.source,
      `/fixtures/${slug(testCase.name)}${extension}`,
      { projectRoot: '/fixtures' }
    );
  }

  function assertVueValid(testCase: AuditCase): void {
    if (testCase.extension && testCase.extension !== '.vue') return;
    const filename = `/fixtures/${slug(testCase.name)}.vue`;
    const parsed = parse(testCase.source, { filename });
    expect(parsed.errors, `${testCase.name}: SFC parse`).toEqual([]);
    const script = compileScript(parsed.descriptor, {
      id: `audit-${slug(testCase.name)}`,
    });
    const template = parsed.descriptor.template;
    if (!template) return;
    const language =
      parsed.descriptor.scriptSetup?.lang ?? parsed.descriptor.script?.lang;
    const compiled = compileTemplate({
      id: `audit-${slug(testCase.name)}`,
      filename,
      source: template.content,
      compilerOptions: {
        bindingMetadata: script.bindings,
        ...(language &&
          /^(?:ts|tsx)$/i.test(language) && {
            expressionPlugins: ['typescript'],
          }),
      },
    });
    expect(compiled.errors, `${testCase.name}: template compile`).toEqual([]);
  }

  function slug(value: string): string {
    return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
  }
});
