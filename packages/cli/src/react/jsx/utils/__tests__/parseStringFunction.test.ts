import nodePath from 'node:path';
import fs from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as t from '@babel/types';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import { parseStrings, clearParsingCaches } from '../parseStringFunction.js';
import { resolveImportPath } from '../resolveImportPath.js';
import { Updates } from '../../../../types/index.js';

vi.mock('node:fs');
vi.mock('../resolveImportPath.js');

const traverse = traverseModule.default || traverseModule;

type Config = Parameters<typeof parseStrings>[3];

const FILE_PATH = 'test.tsx';

/**
 * Runs parseStrings for the import of `functionName` in `code`, the way
 * createInlineUpdates does for every GT import it finds.
 */
function run(code: string, functionName: string, config: Partial<Config> = {}) {
  const output = {
    updates: [] as Updates,
    errors: [] as string[],
    warnings: new Set<string>(),
  };
  const ast = parse(code, {
    sourceType: 'module',
    plugins: ['jsx', 'typescript'],
  });
  traverse(ast, {
    ImportSpecifier(path) {
      if (
        t.isIdentifier(path.node.imported) &&
        path.node.imported.name === functionName
      ) {
        parseStrings(
          path.node.local.name,
          functionName,
          path,
          {
            parsingOptions: { conditionNames: [] },
            file: FILE_PATH,
            ignoreInlineMetadata: false,
            ignoreDynamicContent: false,
            ignoreInvalidIcu: false,
            ignoreInlineListContent: true,
            ignoreTaggedTemplates: false,
            ignoreGlobalTaggedTemplates: false,
            autoderiveMethod: 'DISABLED',
            ...config,
          },
          output
        );
      }
    },
  });
  return output;
}

/** Every update as [source, metadata], without the bookkeeping fields. */
function extracted({ updates }: { updates: Updates }) {
  return updates.map(({ dataFormat, source, metadata }) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { filePaths, staticId, ...rest } = metadata;
    expect(dataFormat).toBe('ICU');
    return [source, rest];
  });
}

const NON_STRING = (code: string) => `Found non-string literal (${code})`;

beforeEach(() => {
  vi.resetAllMocks();
  clearParsingCaches();
});

describe('parseStrings', () => {
  // msg() cases run with inline lists enabled, like the array cases below
  const lists = { ignoreInlineListContent: false };

  it.each<[string, string, string, unknown[], Partial<Config>?]>([
    // Hooks and their metadata
    [
      'a useGT() call with $id',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const t = useGT();
       t('hello world', { $id: 'greeting' });`,
      [['hello world', { id: 'greeting' }]],
    ],
    [
      'an awaited getGT() call with $context',
      'getGT',
      `import { getGT } from 'generaltranslation';
       async function test() {
         const t = await getGT();
         t('hello world', { $context: 'page' });
       }`,
      [['hello world', { context: 'page' }]],
    ],
    [
      'a template literal without expressions',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const t = useGT();
       t(\`hello world\`);`,
      [['hello world', {}]],
    ],
    [
      '$id, $context and $maxChars together',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const gt = useGT();
       gt("hello world", { $id: 'greeting', $context: 'homepage', $maxChars: 25 });`,
      [['hello world', { id: 'greeting', context: 'homepage', maxChars: 25 }]],
    ],
    [
      '$maxChars next to an ICU variable',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const gt = useGT();
       gt("hello, {name}", { name: "John", $maxChars: 10 });`,
      [['hello, {name}', { maxChars: 10 }]],
    ],
    [
      '$maxChars of zero',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const gt = useGT();
       gt("hello world", { $maxChars: 0 });`,
      [['hello world', { maxChars: 0 }]],
    ],
    [
      'a negative $maxChars as its absolute value',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const gt = useGT();
       gt("hello world", { $maxChars: -5 });`,
      [['hello world', { maxChars: 5 }]],
    ],
    [
      '$requiresReview: true',
      'useGT',
      `import { useGT } from 'gt-react';
       const gt = useGT();
       gt('hello world', { $requiresReview: true });`,
      [['hello world', { requiresReview: true }]],
    ],
    [
      '$requiresReview: false',
      'useGT',
      `import { useGT } from 'gt-react';
       const gt = useGT();
       gt('hello world', { $requiresReview: false });`,
      [['hello world', { requiresReview: false }]],
    ],
    [
      'no metadata from options without the $ prefix',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const t = useGT();
       t('hello world', { id: 'static-id', context: 'static-context' });`,
      [['hello world', {}]],
    ],

    // Aliases of the translation function
    [
      'a call through a chain of aliases',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function test() {
         const translate = useGT();
         const t = translate;
         const a = t;
         const b = a;
         const c = b;
         c('hello world', { $id: 'deep-alias' });
       }`,
      [['hello world', { id: 'deep-alias' }]],
    ],
    [
      'calls through the original and its aliases',
      'getGT',
      `import { getGT } from 'generaltranslation';
       async function test() {
         const translate = await getGT();
         const t = translate;
         const alias = t;
         translate('original call', { $id: 'original' });
         t('alias call', { $context: 'page' });
         t(\`template literal\`);
         alias('deep alias call', { $id: 'deep' });
       }`,
      [
        ['deep alias call', { id: 'deep' }],
        ['alias call', { context: 'page' }],
        ['template literal', {}],
        ['original call', { id: 'original' }],
      ],
    ],
    [
      'an alias created in a nested function',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function outer() {
         const translate = useGT();
         function inner() {
           const t = translate;
           t('inner scope', { $id: 'inner' });
         }
         translate('outer scope', { $id: 'outer' });
         inner();
       }`,
      [
        ['inner scope', { id: 'inner' }],
        ['outer scope', { id: 'outer' }],
      ],
    ],
    [
      'only the direct call when an alias is assigned conditionally',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function test(condition) {
         const translate = useGT();
         const t = condition ? translate : null;
         if (t) {
           t('conditional message', { $id: 'conditional' });
         }
         translate('direct usage', { $id: 'direct' });
       }`,
      [['direct usage', { id: 'direct' }]],
    ],
    [
      'an alias declared after an unrelated destructuring',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function test() {
         const translate = useGT();
         const { length } = 'test';
         const t = translate;
         t('destructured test', { $id: 'destructured' });
       }`,
      [['destructured test', { id: 'destructured' }]],
    ],
    [
      'aliases that are reassigned to each other',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function test() {
         const translate = useGT();
         let t = translate;
         let a = t;
         t = a;
         t('circular test', { $id: 'circular' });
       }`,
      [['circular test', { id: 'circular' }]],
    ],

    // The translation function passed to other functions
    [
      'a callback passed to a function declaration',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function getGreeting(t) {
         return t('hello world', { $id: 'greeting' });
       }
       const t = useGT();
       getGreeting(t);`,
      [['hello world', { id: 'greeting' }]],
    ],
    [
      'a callback passed to an arrow function',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const getGreeting = (t) => {
         return t('hello world', { $context: 'page' });
       };
       const t = useGT();
       getGreeting(t);`,
      [['hello world', { context: 'page' }]],
    ],
    [
      'a helper once per call that passes the callback or an alias',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function helper(translator) {
         return translator('helper message', { $id: 'helper' });
       }
       function test() {
         const translate = useGT();
         const t = translate;
         helper(translate);
         helper(t);
       }`,
      [
        ['helper message', { id: 'helper' }],
        ['helper message', { id: 'helper' }],
      ],
    ],
    [
      'a function that passes the callback to itself',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function renderTree(gt, nodes) {
         gt('leaf node', { $id: 'leaf' });
         gt('branch node', { $id: 'branch' });
         for (const child of nodes) {
           renderTree(gt, child.children);
         }
       }
       const gt = useGT();
       renderTree(gt, tree);`,
      [
        ['leaf node', { id: 'leaf' }],
        ['branch node', { id: 'branch' }],
      ],
    ],
    [
      'functions that pass the callback to each other',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function processEven(gt, n) {
         gt('even case', { $id: 'even' });
         if (n > 0) processOdd(gt, n - 1);
       }
       function processOdd(gt, n) {
         gt('odd case', { $id: 'odd' });
         if (n > 0) processEven(gt, n - 1);
       }
       const gt = useGT();
       processEven(gt, 10);`,
      [
        ['even case', { id: 'even' }],
        ['odd case', { id: 'odd' }],
      ],
    ],
    [
      'an arrow function that passes the callback to itself in a closure',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const traverse = (gt, node) => {
         gt('visiting node', { $id: 'visit' });
         node.children.forEach(child => traverse(gt, child));
       };
       const gt = useGT();
       traverse(gt, root);`,
      [['visiting node', { id: 'visit' }]],
    ],
    [
      'a recursive function that also calls a helper',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function formatLabel(gt) {
         return gt('label text', { $id: 'label' });
       }
       function walkTree(gt, node) {
         gt('tree node', { $id: 'node' });
         formatLabel(gt);
         if (node.left) walkTree(gt, node.left);
         if (node.right) walkTree(gt, node.right);
       }
       const gt = useGT();
       walkTree(gt, binaryTree);`,
      [
        ['tree node', { id: 'node' }],
        ['label text', { id: 'label' }],
      ],
    ],

    // msg()
    [
      'a msg() call',
      'msg',
      `import { msg } from 'gt-next';
       msg('hello world');`,
      [['hello world', {}]],
    ],
    [
      'a msg() template literal without expressions',
      'msg',
      `import { msg } from 'generaltranslation';
       msg(\`hello world\`);`,
      [['hello world', {}]],
      lists,
    ],
    [
      'an aliased msg import',
      'msg',
      `import { msg as message } from 'generaltranslation';
       message('aliased msg call');`,
      [['aliased msg call', {}]],
      lists,
    ],
    [
      'msg() but not msg.decode()',
      'msg',
      `import { msg } from 'generaltranslation';
       msg.decode('should not work');
       msg('should work');`,
      [['should work', {}]],
      lists,
    ],
    [
      'msg() calls in functions, conditions and methods',
      'msg',
      `import { msg } from 'generaltranslation';
       function test() {
         const result = msg('function context');
         return result;
       }
       const arrow = () => msg('arrow function');
       if (true) {
         msg('conditional context');
       }
       const obj = {
         method() {
           msg('object method');
         }
       };`,
      [
        ['function context', {}],
        ['arrow function', {}],
        ['conditional context', {}],
        ['object method', {}],
      ],
      lists,
    ],
    [
      'the msg() inside a useMessages() call',
      'msg',
      `import { msg, useMessages } from 'gt-react';
       const m = useMessages();
       m(msg("some string"));`,
      [['some string', {}]],
      lists,
    ],

    // msg() arrays (processTranslationCall has its own array cases)
    [
      'a msg() array with an indexed $id and shared $context',
      'msg',
      `import { msg } from 'gt-next';
       msg(["a", "b"], { $id: "x", $context: "nav" });`,
      [
        ['a', { id: 'x.0', context: 'nav' }],
        ['b', { id: 'x.1', context: 'nav' }],
      ],
      lists,
    ],

    // useMessages() / getMessages() ignore metadata and accept dynamic
    // arguments, because the argument may be an encoded msg()
    [
      'a useMessages() call without its metadata',
      'useMessages',
      `import { useMessages } from 'generaltranslation';
       const t = useMessages();
       t('hello world', { $id: 'greeting', $context: 'homepage' });`,
      [['hello world', {}]],
    ],
    [
      'an awaited getMessages() call without its metadata',
      'getMessages',
      `import { getMessages } from 'generaltranslation';
       async function test() {
         const t = await getMessages();
         t('hello world', { $context: 'page' });
       }`,
      [['hello world', {}]],
    ],
    [
      'a useMessages() template literal without expressions',
      'useMessages',
      `import { useMessages } from 'generaltranslation';
       const t = useMessages();
       t(\`hello world\`);`,
      [['hello world', {}]],
    ],
    [
      'a useMessages() callback passed to a function',
      'useMessages',
      `import { useMessages } from 'generaltranslation';
       function getGreeting(t) {
         return t('hello world', { $id: 'greeting' });
       }
       const t = useMessages();
       getGreeting(t);`,
      [['hello world', {}]],
    ],
    [
      'a getMessages() callback passed to a function',
      'getMessages',
      `import { getMessages } from 'generaltranslation';
       function getGreeting(t) {
         return t('hello world', { $context: 'page' });
       }
       async function test() {
         const t = await getMessages();
         getGreeting(t);
       }`,
      [['hello world', {}]],
    ],
    [
      'nothing from a msg() passed to useMessages()',
      'useMessages',
      `import { msg, useMessages } from 'gt-react';
       const m = useMessages();
       m(msg("hello world"));`,
      [],
    ],
    [
      'nothing from a useMessages() template literal with expressions',
      'useMessages',
      `import { useMessages } from 'generaltranslation';
       const t = useMessages();
       const name = 'world';
       t(\`hello \${name}\`);`,
      [],
    ],
    [
      'nothing from a useMessages() call with a variable',
      'useMessages',
      `import { useMessages } from 'generaltranslation';
       const t = useMessages();
       const message = 'hello world';
       t(message);`,
      [],
    ],
    [
      'nothing from a getMessages() call with a variable',
      'getMessages',
      `import { getMessages } from 'generaltranslation';
       async function test() {
         const t = await getMessages();
         const message = 'hello world';
         t(message);
       }`,
      [],
    ],
  ])('extracts %s', (_name, functionName, code, expected, config) => {
    const result = run(code, functionName, config);

    expect(result.errors).toEqual([]);
    expect(result.warnings.size).toBe(0);
    expect(extracted(result)).toEqual(expected);
  });

  it('records the file path on every update', () => {
    const { updates } = run(
      `import { msg } from 'gt-next';
       msg('hello world');`,
      'msg'
    );

    expect(updates).toEqual([
      {
        dataFormat: 'ICU',
        source: 'hello world',
        metadata: { filePaths: [FILE_PATH] },
      },
    ]);
  });

  it('attaches the surrounding source code when asked to', () => {
    const lines = [
      'import { useGT } from "gt-next";',
      '',
      'function Page() {',
      '  const gt = useGT();',
      '  const name = "world";',
      '  const greeting = gt("Hello, {name}!");',
      '  return greeting;',
      '}',
    ];
    const code = lines.join('\n');
    vi.mocked(fs.readFileSync).mockReturnValue(code);

    const { updates } = run(code, 'useGT', {
      file: nodePath.resolve('src/page.tsx'),
      includeSourceCodeContext: true,
    });

    expect(updates.map((update) => update.metadata.sourceCode)).toEqual([
      {
        [nodePath.join('src', 'page.tsx')]: [
          {
            before: lines.slice(0, 5).join('\n'),
            target: lines[5],
            after: lines.slice(6).join('\n'),
          },
        ],
      },
    ]);
  });

  // [description, function, code, expected error fragments, updates still extracted]
  it.each<[string, string, string, string[], unknown[], Partial<Config>?]>([
    [
      'a template literal with expressions',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const t = useGT();
       const name = 'world';
       t(\`hello \${name}\`);`,
      [NON_STRING('`hello ${name}`')],
      [],
    ],
    [
      'a variable argument',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const t = useGT();
       const message = 'hello world';
       t(message);`,
      [NON_STRING('message')],
      [],
    ],
    [
      'dynamic arguments passed to an alias',
      'useGT',
      `import { useGT } from 'generaltranslation';
       function test() {
         const translate = useGT();
         const t = translate;
         const name = 'dynamic';
         t(\`hello \${name}\`);
         t(name);
       }`,
      [NON_STRING('`hello ${name}`'), NON_STRING('name')],
      [],
    ],
    [
      'useGT() in an async function',
      'useGT',
      `import { useGT } from 'generaltranslation';
       async function test() {
         const t = useGT();
         t('hello world');
       }`,
      ['Found useGT() in an async function. Use getGT() instead'],
      [],
    ],
    [
      'getGT() in a synchronous function',
      'getGT',
      `import { getGT } from 'generaltranslation';
       function test() {
         const t = getGT();
         t('hello world');
       }`,
      ['Found getGT() in a synchronous function. Use useGT() instead'],
      [],
    ],
    [
      'useMessages() in an async function',
      'useMessages',
      `import { useMessages } from 'generaltranslation';
       async function test() {
         const t = useMessages();
         t('hello world');
       }`,
      ['in an async function'],
      [],
    ],
    [
      'getMessages() in a synchronous function',
      'getMessages',
      `import { getMessages } from 'generaltranslation';
       function test() {
         const t = getMessages();
         t('hello world');
       }`,
      ['in a synchronous function'],
      [],
    ],
    [
      'a string $maxChars',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const gt = useGT();
       gt("hello world", { $maxChars: "invalid" });`,
      ['Found invalid maxChars value: $maxChars: "invalid"'],
      [['hello world', {}]],
    ],
    [
      'a boolean $maxChars',
      'useGT',
      `import { useGT } from 'generaltranslation';
       const gt = useGT();
       gt("hello world", { $maxChars: true });`,
      ['Found invalid maxChars value: $maxChars: true'],
      [['hello world', {}]],
    ],
    [
      'a string $requiresReview',
      'useGT',
      `import { useGT } from 'gt-react';
       const gt = useGT();
       gt('hello world', { $requiresReview: 'true' });`,
      ["Found invalid requiresReview value: $requiresReview: 'true'"],
      [['hello world', {}]],
    ],
    [
      'a dynamic $requiresReview',
      'useGT',
      `import { useGT } from 'gt-react';
       const flag = Math.random() > 0.5;
       const gt = useGT();
       gt('hello world', { $requiresReview: flag });`,
      ['Found non-static expression for attribute $requiresReview: flag'],
      [['hello world', {}]],
    ],
    [
      'a msg() template literal with expressions',
      'msg',
      `import { msg } from 'generaltranslation';
       const name = 'world';
       msg(\`hello \${name}\`);`,
      [NON_STRING('`hello ${name}`')],
      [],
      lists,
    ],
    [
      'a msg() call with a variable',
      'msg',
      `import { msg } from 'generaltranslation';
       const message = 'hello world';
       msg(message);`,
      [NON_STRING('message')],
      [],
      lists,
    ],
    [
      'a variable inside a msg() array',
      'msg',
      `import { msg } from 'gt-next';
       const someVar = "dynamic";
       msg(["hello", someVar]);`,
      [NON_STRING('someVar')],
      [['hello', {}]],
      lists,
    ],
  ])('reports %s', (_name, functionName, code, errors, expected, config) => {
    const result = run(code, functionName, config);

    expect(result.errors).toEqual(
      errors.map((error) => expect.stringContaining(error))
    );
    expect(extracted(result)).toEqual(expected);
  });

  it.each([
    [
      't() with a template literal',
      't',
      `import { t } from 'gt-react/browser';
       const name = "John";
       t(\`Hello, \${name}\`);`,
    ],
    [
      't() with a concatenation',
      't',
      `import { t } from 'gt-react/browser';
       const name = "John";
       t("Hello, " + name);`,
    ],
    [
      'msg() with a template literal',
      'msg',
      `import { msg } from 'gt-react';
       const name = "John";
       msg(\`Hello, \${name}\`);`,
    ],
    [
      'msg() with a concatenation',
      'msg',
      `import { msg } from 'gt-react';
       const name = "John";
       msg("Hello, " + name);`,
    ],
    [
      'useGT() with a template literal',
      'useGT',
      `import { useGT } from 'gt-react';
       const name = "John";
       const gt = useGT();
       gt(\`Hello, \${name}\`);`,
    ],
    [
      'useGT() with a concatenation',
      'useGT',
      `import { useGT } from 'gt-react';
       const name = "John";
       const gt = useGT();
       gt("Hello, " + name);`,
    ],
    [
      'getGT() with a template literal',
      'getGT',
      `import { getGT } from 'gt-react';
       const name = "John";
       async function test() {
         const gt = await getGT();
         gt(\`Hello, \${name}\`);
       }`,
    ],
  ])('autoderives %s', (_name, functionName, code) => {
    const result = run(code, functionName, { autoderiveMethod: 'AUTO' });

    expect(result.errors).toEqual([]);
    expect(extracted(result)).toEqual([['Hello, John', {}]]);
  });
});

describe('parseStrings through callbacks in the same file', () => {
  const HOOK = `import { useGT } from 'gt-react';`;

  it.each<[string, string, string[]]>([
    [
      'closures in a lookup table called with a dynamic key',
      `const labels = {
         shipped: (t) => t('Shipped'),
         pending: (t) => t('Pending'),
       };
       function Status({ kind }) {
         const t = useGT();
         return labels[kind](t);
       }`,
      ['Shipped', 'Pending'],
    ],
    [
      'only the closure a static key selects',
      `const labels = { shipped: (t) => t('Shipped'), pending: (t) => t('Pending') };
       function Status() {
         const t = useGT();
         return labels.shipped(t);
       }`,
      ['Shipped'],
    ],
    [
      'a closure called optionally',
      `const labels = { shipped: (t) => t('Shipped') };
       function Status({ kind }) {
         const t = useGT();
         return labels[kind]?.(t);
       }`,
      ['Shipped'],
    ],
    [
      'a hook that returns { t } from a variable',
      `function useCreateForm() {
         const t = useGT();
         return { t, fields: [] };
       }
       function Form() {
         const { t } = useCreateForm();
         return t('Create');
       }`,
      ['Create'],
    ],
    [
      'a hook that returns { t: useGT() } from an arrow body',
      `const useCreateForm = () => ({ t: useGT() });
       function Form() {
         const { t } = useCreateForm();
         return t('Create');
       }`,
      ['Create'],
    ],
    [
      't renamed through destructuring',
      `const useCreateForm = () => ({ t: useGT() });
       function Form() {
         const { t: translate } = useCreateForm();
         return translate('Renamed');
       }`,
      ['Renamed'],
    ],
    [
      't read as a field of what a hook returns',
      `const useCreateForm = () => ({ t: useGT() });
       function Form() {
         const form = useCreateForm();
         return form.t('Field');
       }`,
      ['Field'],
    ],
    [
      'label fields called through .map()',
      `const columns = [
         { key: 'name', label: (t) => t('Name') },
         { key: 'email', label: (t) => t('Email') },
       ];
       function Table() {
         const t = useGT();
         return columns.map((item) => item.label(t));
       }`,
      ['Name', 'Email'],
    ],
    [
      'label fields called in a for-of loop',
      `const columns = [{ label: (t) => t('Name') }];
       function Table() {
         const t = useGT();
         for (const { label } of columns) label(t);
       }`,
      ['Name'],
    ],
    [
      'a destructured object argument',
      `function renderHeader({ t, title }) {
         return t('Header');
       }
       function Page() {
         const t = useGT();
         return renderHeader({ t, title: 'x' });
       }`,
      ['Header'],
    ],
    [
      'a field of an object argument',
      `function renderHeader(options) {
         return options.t('Header');
       }
       function Page() {
         const t = useGT();
         return renderHeader({ t });
       }`,
      ['Header'],
    ],
    [
      'a callback that a helper calls with t',
      `function withT(render) {
         const t = useGT();
         return render(t);
       }
       const label = withT((t) => t('Rendered'));`,
      ['Rendered'],
    ],
    [
      'a closure that passes t to a nested closure table',
      `const inner = { a: (t) => t('Inner') };
       const outer = { a: (t) => inner.a(t) };
       function Status({ kind }) {
         const t = useGT();
         return outer[kind](t);
       }`,
      ['Inner'],
    ],
    [
      'a label prop called by a component with t',
      `function Field({ label }) {
         const t = useGT();
         return <span>{label(t)}</span>;
       }
       const field = <Field label={(t) => t('Email')} />;`,
      ['Email'],
    ],
    [
      'a label prop read from props',
      `function Field(props) {
         const t = useGT();
         return <span>{props.label(t)}</span>;
       }
       const field = <Field label={(tr) => tr('Email')} />;`,
      ['Email'],
    ],
    [
      't passed as a prop to a component',
      `function Field(props) {
         return <span>{props.t('Prop')}</span>;
       }
       function Page() {
         const t = useGT();
         return <Field t={t} />;
       }`,
      ['Prop'],
    ],
    [
      't returned in an object from a helper it is passed to',
      `const wrap = (value) => ({ t: value });
       function Page() {
         const t = useGT();
         const { t: translate } = wrap(t);
         return translate('Hello');
       }`,
      ['Hello'],
    ],
    [
      'a hook that returns { t } as const',
      `function useForm() {
         return { t: useGT() } as const;
       }
       function Form() {
         const { t } = useForm();
         return t('Save');
       }`,
      ['Save'],
    ],
    [
      'sibling lookups into the same table',
      `const labels = { a: (t) => t('First'), b: (t) => t('Second') };
       const choices = { first: labels.a, second: labels.b };
       function Status({ kind }) {
         const t = useGT();
         return choices[kind](t);
       }`,
      ['First', 'Second'],
    ],
    [
      'a named callback passed to .map()',
      `const columns = [{ label: (t) => t('Name') }];
       function Table() {
         const t = useGT();
         const render = (column) => column.label(t);
         return columns.map(render);
       }`,
      ['Name'],
    ],
    [
      't returned through a recursive walker',
      `function Page() {
         const t = useGT();
         function visit(node, f) {
           if (node.child) return visit(node.child, t);
           return f;
         }
         return visit({ child: {} }, String)('Save');
       }`,
      ['Save'],
    ],
    [
      't returned through mutually recursive helpers',
      `function Page() {
         const t = useGT();
         function visit(node, f) {
           if (node) return visitChild(node.child, t);
           return f;
         }
         function visitChild(node, f) {
           return visit(node, f);
         }
         return visit({}, String)('Save');
       }`,
      ['Save'],
    ],
    [
      't passed through the same helper twice',
      `const wrap = (value) => ({ tr: value });
       function Page() {
         const t = useGT();
         return wrap(wrap(t).tr).tr('Save');
       }`,
      ['Save'],
    ],
    [
      't in variables that refer to each other',
      `function Page() {
         const t = useGT();
         var a = { x: t, y: b };
         var b = a;
         return b.x('Save');
       }`,
      ['Save'],
    ],
    [
      't forwarded through spread props',
      `function Child({ t }) {
         return t('Save');
       }
       function Parent(props) {
         return <Child {...props} />;
       }
       function Page() {
         const t = useGT();
         return <Parent t={t} />;
       }`,
      ['Save'],
    ],
    [
      't passed to a component read from an object',
      `function Field({ t }) {
         return t('Save');
       }
       const UI = { Field };
       function Page() {
         const t = useGT();
         return <UI.Field t={t} />;
       }`,
      ['Save'],
    ],
    [
      'array elements after a spread',
      `const pair = [(t) => t('First'), (t) => t('Second')];
       const labels = [...pair, (t) => t('Third')];
       function Status() {
         const t = useGT();
         return labels.map((label) => label(t));
       }`,
      ['First', 'Second', 'Third'],
    ],
    [
      'an array element after an empty spread',
      `const prefix = [];
       const labels = [...prefix, (tr) => tr('Save')];
       function Page() {
         const t = useGT();
         return labels[0](t);
       }`,
      ['Save'],
    ],
    [
      't returned from the same helper twice through a variable',
      `function wrap(value) {
         const result = { tr: value };
         return result;
       }
       function Page() {
         const t = useGT();
         return wrap(wrap(t).tr).tr('Save');
       }`,
      ['Save'],
    ],
    [
      't returned from the same nested helpers twice',
      `const identity = (x) => x;
       const wrap = (x) => identity(x);
       function Page() {
         const t = useGT();
         return wrap(wrap(t))('Save');
       }`,
      ['Save'],
    ],
    [
      'a callback prop of a recursive component that forwards its props',
      `function Tree(props) {
         const t = useGT();
         return <>{props.label(t)}{props.node.child && <Tree {...props} node={props.node.child} />}</>;
       }
       function Page({ root }) {
         return <Tree node={root} label={(tr) => tr('Save')} />;
       }`,
      ['Save'],
    ],
  ])('follows %s', (_name, code, expected) => {
    const result = run(`${HOOK}\n${code}`, 'useGT');

    expect(result.errors).toEqual([]);
    expect(extracted(result)).toEqual(expected.map((source) => [source, {}]));
  });

  it('follows an awaited getGT() returned from a helper', () => {
    const result = run(
      `import { getGT } from 'gt-next/server';
       async function loadPage() {
         return { t: await getGT() };
       }
       async function Page() {
         const { t } = await loadPage();
         return t('Server', { $context: 'page' });
       }`,
      'getGT'
    );

    expect(extracted(result)).toEqual([['Server', { context: 'page' }]]);
  });

  it.each([
    [
      'a local function named t',
      `function t(value) { return value; }
       t('Not translated');
       function Page() {
         const translate = useGT();
         return translate('Translated');
       }`,
    ],
    [
      'a callback parameter named t that receives something else',
      `const labels = { a: (t) => t('Not translated') };
       function Page({ format }) {
         const t = useGT();
         labels.a(format);
         return t('Translated');
       }`,
    ],
    [
      'the result of a helper that only returns what it is given',
      `const identity = (value) => value;
       function Page({ format }) {
         const t = useGT();
         identity(t);
         identity(format)('Not translated');
         return t('Translated');
       }`,
    ],
    [
      'a callback given to another call of the same helper',
      `function apply(value, render) {
         return render(value);
       }
       function Page({ format }) {
         const t = useGT();
         apply(format, (f) => f('Not translated'));
         return apply(t, (tr) => tr('Translated'));
       }`,
    ],
    [
      'array elements a literal index does not select',
      `const labels = [(format) => format('Not translated'), (t) => t('Translated')];
       function Page() {
         const t = useGT();
         return labels[1](t);
       }`,
    ],
    [
      'array elements that an array method does not call',
      `const labels = [(t) => t('Not translated')];
       function Page() {
         const t = useGT();
         labels.includes(t);
         return t('Translated');
       }`,
    ],
    [
      'a local function named like an intrinsic tag',
      `function button({ t }) {
         return t('Not translated');
       }
       function Page() {
         const t = useGT();
         return <button t={t}>{t('Translated')}</button>;
       }`,
    ],
  ])('does not follow %s', (_name, code) => {
    const result = run(`${HOOK}\n${code}`, 'useGT');

    expect(extracted(result)).toEqual([['Translated', {}]]);
  });

  // Each shape defines `Self` in terms of `Other`; pairing every shape with
  // every other one, and with itself, makes recursive and mutually recursive code.
  const shapes = [
    `function Self(props) {
       const t = useGT();
       return <>{props.label?.(t)}<Other {...props} t={t} node={props.node.child} /></>;
     }`,
    `function Self(v, f) { return f ? Other(f(v), v) : Other({ k: v }, Self); }`,
    `const Self = (v) => (w) => Other(w)(v);`,
    `const Self = { a: (v) => Other.a(v), b: (v) => Self[v](v), c: [...Other.c, (v) => v('Save')] };`,
    `function Self(v) { const r = { tr: v, next: Other }; return r.next(r.tr); }`,
    `function Self(v) { return Self({ k: v }).k; }`,
    `function Self(items, v) {
       for (const item of items) item.label(v);
       return Other(items.map((x) => x.label), v);
     }`,
    `const Self = [...Other, (v) => Self[0](v), ...Self];`,
  ];
  const page = `function Page() {
    const t = useGT();
    return [Self(t, t), Other(t), <Self t={t} label={(tr) => tr('Save')} />, <Other {...{ t }} />, Self({ t })(t), Self[0]?.(t), Other.a(t)];
  }`;
  it.each(
    shapes.flatMap((self, i) =>
      shapes.map((other, j) => [
        i,
        j,
        `${self}\n${other.replace(/Self|Other/g, (m) => (m === 'Self' ? 'Other' : 'Self'))}`,
      ])
    )
  )('terminates on recursive shapes %i and %i', (_i, _j, code) => {
    expect(() => run(`${HOOK}\n${code}\n${page}`, 'useGT')).not.toThrow();
  });

  it('stops following silently past its depth bound', () => {
    const aliases = Array.from(
      { length: 5000 },
      (_, i) => `const a${i + 1} = a${i};`
    );
    const code = `${HOOK}
      function Page() {
        const a0 = useGT();
        ${aliases.join('\n')}
        a0('Near');
        return a5000('Far');
      }`;

    expect(extracted(run(code, 'useGT'))).toEqual([['Near', {}]]);
  });

  it.each([
    ['custom: render, fallback: layout'],
    ['fallback: layout, custom: render'],
  ])(
    'follows every function a table call selects, in either order: %s',
    (entries) => {
      const code = `${HOOK}
        function Page({ kind }) {
          const t = useGT();
          function layout(defaults) {
            function render(overrides) {
              function translator() {
                if (overrides.t) return overrides.t;
                return defaults.t;
              }
              return overrides.label(translator());
            }
            if (defaults.t) return render({ label: (tr) => tr('Default') });
            const handlers = { ${entries} };
            return handlers[kind]({ t, label: (tr) => tr('Custom') });
          }
          return layout({});
        }`;

      const sources = extracted(run(code, 'useGT')).map(([source]) => source);

      expect(sources.sort()).toEqual(['Custom', 'Default']);
    }
  );

  it('resolves repeatedly doubled spreads once per distinct element', () => {
    const levels = Array.from(
      { length: 30 },
      (_, i) => `const a${i + 1} = [...a${i}, ...a${i}];`
    );
    const code = `${HOOK}
      const a0 = [(t) => t('Save')];
      ${levels.join('\n')}
      function Page() {
        const t = useGT();
        return a30.map((label) => label(t));
      }`;

    expect(extracted(run(code, 'useGT'))).toEqual([['Save', {}]]);
  });
});

describe('parseStrings across files', () => {
  /**
   * Serves `files` (absolute path -> code). Imports resolve through `aliases`
   * or relative to the importing file, so a wrong importing file resolves to
   * nothing.
   */
  function mockProject(
    files: Record<string, string>,
    aliases: Record<string, string> = {}
  ) {
    vi.mocked(fs.readFileSync).mockImplementation((file) => {
      const code = files[String(file)];
      if (code === undefined) throw new Error(`File not found: ${file}`);
      return code;
    });
    vi.mocked(resolveImportPath).mockImplementation(
      (currentFile, importPath) => {
        const resolved =
          aliases[importPath] ??
          `${nodePath.posix.resolve(nodePath.posix.dirname(currentFile), importPath)}.ts`;
        return resolved in files ? resolved : null;
      }
    );
  }

  /** A component that passes gt to `fn`, imported from `from`. */
  const component = (fn: string, from: string) => `
    import { useGT } from 'gt-react';
    import { ${fn} } from '${from}';
    function Component() {
      const gt = useGT();
      ${fn}(gt);
    }
  `;
  const extract = (code: string) =>
    run(code, 'useGT', { file: '/app/page.tsx' });

  it.each<[string, string, Record<string, string>, unknown[]]>([
    [
      // './helpers' only resolves relative to utils.ts, not to the page
      'a chain of three files',
      component('getDetails', '@lib/utils'),
      {
        '/lib/src/utils.ts': `
          import { getLabel } from './helpers';
          export function getDetails(gt) {
            gt('detail string', { $id: 'detail' });
            getLabel(gt);
          }`,
        '/lib/src/helpers.ts': `
          export function getLabel(gt) {
            gt('label string', { $id: 'label' });
          }`,
      },
      [
        ['detail string', { id: 'detail' }],
        ['label string', { id: 'label' }],
      ],
    ],
    [
      'a re-export',
      component('process', '@lib/utils'),
      {
        '/lib/src/utils.ts': `export { process } from './processor';`,
        '/lib/src/processor.ts': `
          export function process(gt) {
            gt('processed', { $id: 'processed' });
          }`,
      },
      [['processed', { id: 'processed' }]],
    ],
    [
      'parameters with a default value',
      component('getCopy', '@lib/utils'),
      {
        '/lib/src/utils.ts': `
          import { formatCopy } from './format';
          export function getCopy(gt = fallback) {
            gt('direct copy', { $id: 'direct' });
            formatCopy(gt);
          }`,
        '/lib/src/format.ts': `
          export function formatCopy(gt = fallback) {
            gt('formatted copy', { $id: 'formatted' });
          }`,
      },
      [
        ['direct copy', { id: 'direct' }],
        ['formatted copy', { id: 'formatted' }],
      ],
    ],
  ])('follows gt through %s', (_name, code, files, expected) => {
    mockProject(files, { '@lib/utils': '/lib/src/utils.ts' });

    const result = extract(code);

    expect(result.errors).toEqual([]);
    expect(result.warnings.size).toBe(0);
    expect(extracted(result)).toEqual(expected);
  });

  it('does not follow what an imported function returns', () => {
    mockProject(
      {
        '/lib/src/utils.ts': `
          export function identity(value) {
            return value;
          }
          const format = identity(String);
          export const label = format('Not translated');`,
      },
      { '@lib/utils': '/lib/src/utils.ts' }
    );

    const result = extract(`
      import { useGT } from 'gt-react';
      import { identity } from '@lib/utils';
      function Component() {
        const gt = useGT();
        identity(gt)('Not followed');
        return gt('Translated');
      }`);

    expect(result.errors).toEqual([]);
    expect(extracted(result)).toEqual([['Translated', {}]]);
  });

  // Regression guard: config.file must be updated at each file boundary
  it('resolves nested imports relative to the file that contains them', () => {
    mockProject(
      {
        '/pkg/src/outer.ts': `
          import { inner } from './inner';
          export function outer(gt) {
            inner(gt);
          }`,
        '/pkg/src/inner.ts': `
          export function inner(gt) {
            gt('inner string', { $id: 'inner' });
          }`,
      },
      { '@pkg/outer': '/pkg/src/outer.ts' }
    );

    const result = extract(component('outer', '@pkg/outer'));

    expect(extracted(result)).toEqual([['inner string', { id: 'inner' }]]);
    expect(
      vi
        .mocked(resolveImportPath)
        .mock.calls.filter(([, importPath]) => importPath === './inner')
        .map(([currentFile]) => currentFile)
    ).toEqual(['/pkg/src/outer.ts']);
  });

  it('warns when the imported function cannot be resolved', () => {
    mockProject({});

    const result = extract(component('getData', '@app/data'));

    expect(result.errors).toEqual([]);
    expect(result.updates).toEqual([]);
    expect([...result.warnings]).toEqual([
      expect.stringContaining(
        'Could not resolve import @app/data for function getData'
      ),
    ]);
  });

  it('warns about an unresolved nested import and keeps the strings found', () => {
    mockProject(
      {
        '/pkg/src/outer.ts': `
          import { inner } from './missing-file';
          export function outer(gt) {
            gt('found', { $id: 'found' });
            inner(gt);
          }`,
      },
      { '@pkg/outer': '/pkg/src/outer.ts' }
    );

    const result = extract(component('outer', '@pkg/outer'));

    expect(result.errors).toEqual([]);
    expect(extracted(result)).toEqual([['found', { id: 'found' }]]);
    expect([...result.warnings]).toEqual([
      expect.stringContaining(
        '/pkg/src/outer.ts (5:18): Could not resolve import ./missing-file for function inner'
      ),
    ]);
  });
});
