import { hashSource } from 'generaltranslation/id';
import { compile, parse } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import type { JsxElement } from '@generaltranslation/format';
import { analyzeSvelteSource, transformSvelteSource } from '../index.js';

function transform(source: string) {
  return transformSvelteSource(source, { parse, filename: 'Fixture.svelte' });
}

const BASIC = `<script>
  import { T as Translate, Var } from 'gt-svelte';
  let name = $state('Ada');
</script>

<Translate context="greeting">
  Hello <b class="x" title="Bold">dear <Var>{name}</Var></b>!
</Translate>
`;

describe('transformSvelteSource', () => {
  it('returns null for components without gt-svelte', () => {
    expect(transform('<p>hello</p>')).toBeNull();
    expect(
      transform(`<script>import { T } from 'other';</script><T>hi</T>`)
    ).toBeNull();
  });

  it('rewrites <T> into hash, metadata, and element/variable snippets', () => {
    const result = transform(BASIC);
    expect(result?.errors).toEqual([]);
    expect(result?.code).toMatchInlineSnapshot(`
      "<script>
        import { T as Translate, Var } from 'gt-svelte';
        let name = $state('Ada');
      </script>

      <Translate _hash="894af089daa035e6" context="greeting">Hello <b class="x" title="Bold">dear <Var>{name}</Var></b>!{#snippet __gt_v_2()}<Var>{name}</Var>{/snippet}{#snippet __gt_e_1(__gt_kids, __gt_d)}<b class="x" title={__gt_d?.ti ?? "Bold"}>{@render __gt_kids()}</b>{/snippet}</Translate>
      "
    `);
    expect(() =>
      compile(result!.code, { filename: 'Fixture.svelte' })
    ).not.toThrow();
  });

  it('redeclares enclosing snippets in the snippets generated for nested content', () => {
    const result = transform(`<script>
  import { T, Select } from 'gt-svelte';
  import W from './W.svelte';
  let s;
</script>
<T><div>{#snippet a()}outer{/snippet}<span>{#snippet a()}inner{/snippet}<W content={a} /></span></div><Select value={s}>{#snippet on()}{#snippet tip()}Hint{/snippet}<W content={tip} />{/snippet}Off</Select></T>`);
    expect(result?.errors).toEqual([]);
    const code = result!.code;
    // The inner declaration shadows the outer one, as in the source.
    expect(code).toContain(
      '{#snippet __gt_e_3(__gt_kids, __gt_d)}{#snippet a()}inner{/snippet}<W content={a} />{/snippet}'
    );
    // Snippets declared in a branch body stay in scope for its content.
    expect(code).toContain(
      '{#snippet tip()}Hint{/snippet}<W content={tip} />{/snippet}'
    );
    expect(() =>
      compile(code, { filename: 'Fixture.svelte', generate: 'server' })
    ).not.toThrow();
  });

  it('keeps snippets declared inside child components', () => {
    const result = transform(`<script>
  import { T } from 'gt-svelte';
  import Tooltip from './Tooltip.svelte';
</script>
<T>See <Tooltip>{#snippet tip()}<em>hint</em>{/snippet}details</Tooltip></T>`);
    expect(result?.errors).toEqual([]);
    expect(result?.code).toContain(
      '{#snippet __gt_e_1(__gt_kids, __gt_d)}<Tooltip>{#snippet tip()}<em>hint</em>{/snippet}{@render __gt_kids()}</Tooltip>{/snippet}'
    );
  });

  it('emits branch-scoped snippets and a selector snippet for Plural', () => {
    const result = transform(`<script>
  import { T, Plural, Num } from 'gt-svelte';
  let count = $state(1);
</script>
<T><Plural n={count}>{#snippet one()}<b>One</b>{/snippet}<Num value={count} /> items</Plural></T>`);
    expect(result?.errors).toEqual([]);
    const code = result!.code;
    expect(code).toContain('_gtm={{"b":{"1":{"t":"p","b":["one","other"]}}}}');
    expect(code).toContain(
      '{#snippet __gt_e_b1_0$2(__gt_kids)}{@render __gt_kids()}{/snippet}'
    );
    expect(code).toContain(
      '{#snippet __gt_e_b1_0$3(__gt_kids, __gt_d)}<b>{@render __gt_kids()}</b>{/snippet}'
    );
    expect(code).toContain(
      '{#snippet __gt_v_b1_1$2()}<Num value={count} />{/snippet}'
    );
    expect(code).toContain(
      '{#snippet __gt_e_1(__gt_pick)}{@render __gt_pick((count))}{/snippet}'
    );
    expect(() => compile(code, { filename: 'Fixture.svelte' })).not.toThrow();
  });

  it('marks an Ordinal for the runtime and selects it on n', () => {
    const result = transform(`<script>
  import { T, Ordinal } from 'gt-svelte';
  let place = $state(1);
</script>
<T><Ordinal n={place} _1="Winner" one="1st">nth</Ordinal></T>`);
    expect(result?.errors).toEqual([]);
    expect(result!.code).toContain(
      '_gtm={{"b":{"1":{"t":"o","b":["=1","one","other"]}}}}'
    );
    expect(result!.code).toContain(
      '{#snippet __gt_e_1(__gt_pick)}{@render __gt_pick((place))}{/snippet}'
    );
  });

  it('needs no runtime metadata for repeated variable names', () => {
    const result = transform(`<script>
  import { T, Var } from 'gt-svelte';
  let { first, second } = $props();
</script>
<T><b><Var name="who">{first}</Var></b> and <Var name="who">{second}</Var> <Var>{first}</Var></T>`);
    expect(result?.errors).toEqual([]);
    expect(result?.code).not.toContain('_gtm');
  });

  it('extracts the whitespace Svelte renders', () => {
    const source = (markup: string) => {
      const analysis = analyzeSvelteSource(
        `<script>import { T, Num } from 'gt-svelte';</script>${markup}`,
        { parse, filename: 'Fixture.svelte' }
      );
      expect(analysis.errors).toEqual([]);
      return analysis.translations[0].source;
    };
    // Whitespace between text and an element or component is one space.
    expect(
      source(`<T>
  You can make <Num value={7} /> of
  <Num value={50} />
  recipes
</T>`)
    ).toEqual([
      'You can make ',
      { i: 1, v: 'n' },
      ' of ',
      { i: 2, v: 'n' },
      ' recipes',
    ]);
    // Whitespace at the edges of a fragment is removed.
    expect(source('<T> Hello <b> world </b></T>')).toEqual([
      'Hello ',
      { t: 'b', i: 1, c: 'world' },
    ]);
    // Whitespace within text and next to expressions is kept as written.
    expect(source('<T>\n  Hello\n    world{" "}\n</T>')).toEqual([
      'Hello\n    world',
      ' ',
    ]);
    // Text on both sides of a comment is adjacent.
    expect(source('<T>a <!-- c --> b</T>')).toEqual(['a ', 'b']);
    // A lone space is dropped where Svelte drops it.
    expect(source('<T><table> <tbody></tbody> </table></T>')).toEqual({
      t: 'table',
      i: 1,
      c: { t: 'tbody', i: 2 },
    });
    expect(
      source('<T><svg><text>a b</text>\n<text> c</text></svg></T>')
    ).toEqual({
      t: 'svg',
      i: 1,
      c: [
        { t: 'text', i: 2, c: 'a b' },
        { t: 'text', i: 3, c: 'c' },
      ],
    });
    expect(
      source('<svelte:options namespace="svg" /><T><g /> <g /></T>')
    ).toEqual([
      { t: 'g', i: 1 },
      { t: 'g', i: 2 },
    ]);
    expect(
      source(
        '<T><svg><foreignObject><b>a</b> <i>b</i></foreignObject></svg></T>'
      )
    ).toMatchObject({ c: { c: [{ t: 'b' }, ' ', { t: 'i' }] } });
    // The HTML parser turns carriage returns into line feeds.
    expect(source('<T><span>a\r\nb&#13;c</span></T>')).toEqual({
      t: 'span',
      i: 1,
      c: 'a\nb\nc',
    });
  });

  it('keeps whitespace as written where Svelte preserves it', () => {
    const source = (markup: string) =>
      analyzeSvelteSource(
        `<script>import { T } from 'gt-svelte';</script>${markup}`,
        { parse, filename: 'Fixture.svelte' }
      ).translations[0].source;
    // The HTML parser drops a line feed that opens a <pre>.
    expect(source('<T><pre>\nfirst\n  second  </pre></T>')).toEqual({
      t: 'pre',
      i: 1,
      c: 'first\n  second  ',
    });
    expect(source('<T><pre>\n<b>a</b></pre></T>')).toEqual({
      t: 'pre',
      i: 1,
      c: { t: 'b', i: 2, c: 'a' },
    });
    expect(source('<pre><T>  a  </T></pre>')).toBe('  a  ');
    expect(source('<svelte:options preserveWhitespace /><T>  a  </T>')).toBe(
      '  a  '
    );
  });

  it('writes out the text Svelte renders for source rendering', () => {
    // The rewritten children, before the generated snippets.
    const body = (markup: string) =>
      transform(
        `<script>import { T } from 'gt-svelte';</script><T>${markup}</T>`
      )!.code.match(/<T _hash="\w+">([\s\S]*?)(?:\{#snippet|<\/T>)/)![1];
    // Whitespace Svelte trims or collapses is written as rendered, so the
    // preserveWhitespace compiler option does not change the source.
    expect(body('\n  Tom &amp; Jerry\n  <b> x </b>\n')).toBe(
      'Tom &amp; Jerry <b>x</b>'
    );
    expect(body('<b>x</b>\n  <!-- c -->\n  <i>y</i>')).toBe(
      '<b>x</b> <!-- c --><i>y</i>'
    );
    // The source renders the same text whether Svelte parses it as HTML
    // or sets it directly, which skips the parser's line feed handling.
    expect(body("<pre>\n  a{'b'}\n</pre>")).toBe("<pre>  a{'b'}\n</pre>");
    expect(body('<pre>\n\na</pre>')).toBe('<pre>\n\na</pre>');
    expect(body('a&#13;b\r\nc')).toBe('a\nb\nc');
    // Whitespace written as entities is written out.
    expect(body('&#32;Hello&#32;')).toBe('Hello');
    expect(body('a&#13;<b>b</b>')).toBe('a <b>b</b>');
    expect(body("{'x'}&#9;&amp;&#123;&#32;<b>b</b>")).toBe(
      "{'x'}\t&amp;&#123; <b>b</b>"
    );
  });

  it('transforms <T> inside blocks and namespace imports', () => {
    const result = transform(`<script>import * as GT from 'gt-svelte';
let items = [1];</script>
{#each items as item}<GT.T>Item <GT.Num value={item} /></GT.T>{/each}`);
    expect(result?.errors).toEqual([]);
    expect(result?.code).toContain(
      '{#snippet __gt_v_1()}<GT.Num value={item} />{/snippet}'
    );
    expect(() =>
      compile(result!.code, { filename: 'Fixture.svelte' })
    ).not.toThrow();
  });

  it('passes a variable whose only child is an expression as its value', () => {
    const result = transform(`<script>
  import { T, Num, Currency, Var } from 'gt-svelte';
  let count = 3;
</script>
<p><Num>{count}</Num> and <Currency
  currency="EUR"
> {count * 2} </Currency></p>
<T>You have <b><Num name="n">{count}</Num></b> items<Var><Num>{count}</Num></Var></T>`);
    expect(result?.errors).toEqual([]);
    const code = result!.code;
    expect(code).toContain(
      '<p><Num value={count}></Num> and <Currency\n  currency="EUR"\n value={count * 2}></Currency></p>'
    );
    expect(code).toContain(
      'You have <b><Num name="n" value={count}></Num></b> items<Var><Num value={count}></Num></Var>'
    );
    expect(code).toContain(
      '{#snippet __gt_v_2()}<Num name="n" value={count}></Num>{/snippet}'
    );
    expect(code).toContain(
      '{#snippet __gt_v_3()}<Var><Num value={count}></Num></Var>{/snippet}'
    );
    expect(() =>
      compile(result!.code, { filename: 'Fixture.svelte' })
    ).not.toThrow();
  });

  it('gives branches whose names contain $ distinct snippet names', () => {
    const result = transform(`<script>
  import { T, Select } from 'gt-svelte';
  let s, t;
</script>
<T><Select value={s}>{#snippet a()}<Select value={t}>{#snippet e()}Nested{/snippet}</Select>{/snippet}{#snippet a$b3$e()}<u>First</u><i>Second</i>{/snippet}</Select></T>`);
    expect(result?.errors).toEqual([]);
    expect(() =>
      compile(result!.code, { filename: 'Fixture.svelte', generate: 'server' })
    ).not.toThrow();
  });

  it('passes variable children as the value in branch snippets', () => {
    const result = transform(`<script>
  import { T, Num, Plural } from 'gt-svelte';
  let count = 3;
</script>
<T><Plural n={count}><Num>{count}</Num> items</Plural></T>`);
    expect(result?.errors).toEqual([]);
    expect(result?.code).toContain(
      '<Plural n={count}><Num value={count}></Num> items</Plural>'
    );
    expect(result?.code).toContain(
      '{#snippet __gt_v_b1_0$2()}<Num value={count}></Num>{/snippet}'
    );
  });

  it('produces a sourcemap', () => {
    const result = transform(BASIC);
    expect(result?.map.mappings).toBeTruthy();
    expect(result?.map.sources).toEqual(['Fixture.svelte']);
  });
});

describe('components with preprocessed styles', () => {
  const SCSS = `<style lang="scss">
  // Sass comment
  $accent: red;
  .x { #{$prop}: $accent; }
</style>`;

  it('ignores <style> inside a script string', () => {
    const source = `<script>
  import { T } from 'gt-svelte';
  const open = '<style>';
</script>
<T>Hello <b>x</b></T>
${SCSS}`;
    const result = transform(source);
    expect(result?.errors).toEqual([]);
    expect(result?.code).toContain("const open = '<style>';");
    expect(result?.code).toContain('<T _hash=');
  });

  it('transforms <T> without parsing the style', () => {
    const source = `<script>
  import { T } from 'gt-svelte';
</script>
<T>Hello <b>x</b></T>
${SCSS}
<T>{x}</T>`;
    const result = transform(source);
    expect(result?.errors).toEqual([
      expect.objectContaining({
        location: expect.objectContaining({ line: 10, column: 3 }),
      }),
    ]);
    expect(result?.code).toContain(SCSS);
    expect(result?.code).toContain('<T _hash=');
  });

  it('keeps <style> elements inside markup as written', () => {
    // Only the top-level <style> is blanked, so the one inside <T> is still
    // found and rejected.
    const analysis = analyzeSvelteSource(
      `<script>import { T } from 'gt-svelte';</script><T>Hi <style>.a { color: red; }</style></T>${SCSS}`,
      { parse }
    );
    expect(analysis.errors.map((error) => error.whatHappened)).toEqual([
      '<style> is not supported inside <T>',
    ]);
  });
});

describe('errors', () => {
  const errorsFor = (markup: string, script = '') =>
    analyzeSvelteSource(
      `<script>import { T, Var, Plural, Ordinal, Select } from 'gt-svelte';${script}</script>${markup}`,
      { parse }
    ).errors.map((error) => error.whatHappened);

  it('rejects unwrapped dynamic content', () => {
    expect(errorsFor('<T>Hi {name}</T>', 'let name;')).toEqual([
      'Dynamic content inside <T> must be wrapped in a variable component',
    ]);
  });

  it('rejects control-flow blocks', () => {
    expect(errorsFor('<T>{#if ok}a{/if}</T>', 'let ok;')).toEqual([
      '{#if} is not supported inside <T>',
    ]);
    expect(errorsFor('<T>{@html x}</T>', 'let x;')).toEqual([
      '{@html} is not supported inside <T>',
    ]);
  });

  it('rejects <style> and <script>', () => {
    expect(errorsFor('<T>Hi <style>.a { color: red; }</style></T>')).toEqual([
      '<style> is not supported inside <T>',
    ]);
    expect(
      errorsFor(
        '<T>Hi <b><svelte:element this="style">a</svelte:element></b></T>'
      )
    ).toEqual(['<style> is not supported inside <T>']);
    expect(errorsFor('<T>Hi <script>let a = { b: 1 };</script></T>')).toEqual([
      '<script> is not supported inside <T>',
    ]);
  });

  it('allows blocks wrapped in <Var>', () => {
    expect(errorsFor('<T>a <Var>{#if ok}b{/if}</Var></T>', 'let ok;')).toEqual(
      []
    );
  });

  it('rejects nested <T>', () => {
    expect(errorsFor('<T>a <b><T>b</T></b></T>')).toEqual([
      '<T> cannot be nested inside another <T>',
    ]);
    expect(errorsFor('<T>a <Var><T>b</T></Var></T>')).toEqual([
      '<T> cannot be nested inside another <T>',
    ]);
  });

  it('rejects <T> nested in a snippet passed to a component inside <T>', () => {
    const source = `<script>
  import { T } from 'gt-svelte';
  import Link from './Link.svelte';
</script>
<T>Read <Link>{#snippet icon()}<T>Nested</T>{/snippet}docs</Link></T>`;
    const expected = [
      {
        whatHappened: '<T> cannot be nested inside another <T>',
        location: expect.objectContaining({ line: 5, column: 31 }),
      },
    ];
    expect(analyzeSvelteSource(source, { parse }).errors).toEqual(expected);
    expect(transform(source)?.errors).toEqual(expected);
  });

  it('rejects dynamic metadata and reserved props', () => {
    expect(errorsFor('<T context={c}>a</T>', 'let c;')).toEqual([
      'The "context" prop on <T> must be a static string',
    ]);
    expect(errorsFor('<T {...props}>a</T>', 'let props;')).toEqual([
      'Spread props are not supported on <T> because its metadata must be known at build time',
    ]);
    expect(errorsFor('<T _hash="x">a</T>')).toEqual([
      'The "_hash" prop on <T> is reserved for the gt-svelte preprocessor',
    ]);
    expect(errorsFor('<T _source="x">a</T>')).toEqual([
      'The "_source" prop on <T> is reserved for the gt-svelte preprocessor',
    ]);
  });

  it('passes the serialized children as _source only with includeSource', () => {
    const [{ source }] = analyzeSvelteSource(BASIC, { parse }).translations;
    const result = transformSvelteSource(BASIC, {
      parse,
      filename: 'Fixture.svelte',
      includeSource: true,
    });

    expect(result?.code).toContain(`_source={${JSON.stringify(source)}}`);
    expect(() =>
      compile(result!.code, { filename: 'Fixture.svelte' })
    ).not.toThrow();
    expect(transform(BASIC)?.code).not.toContain('_source');
  });

  it('rejects snippets declared directly inside <T>', () => {
    expect(errorsFor('<T>{#snippet s()}a{/snippet}b</T>')).toEqual([
      '{#snippet} cannot be declared directly inside <T> because Svelte would pass it to <T> as a prop',
    ]);
  });

  it('rejects dynamic variable names and branch values', () => {
    expect(errorsFor('<T><Var name={n}>a</Var></T>', 'let n;')).toEqual([
      'The "name" prop on <Var> must be a static string inside <T>',
    ]);
    expect(errorsFor('<T><Plural n={1} one={x} /></T>', 'let x;')).toEqual([
      'The "one" branch of <Plural> must be a static string or a {#snippet one()}',
    ]);
    expect(
      errorsFor('<T><Plural n={1}>{#snippet lots()}a{/snippet}</Plural></T>')
    ).toEqual(['{#snippet lots()} is not a plural form']);
    expect(
      errorsFor('<T><Ordinal n={1}>{#snippet _01()}a{/snippet}</Ordinal></T>')
    ).toEqual(['{#snippet _01()} is not a plural form']);
  });

  it('rejects spread props on Plural and Select', () => {
    expect(
      errorsFor('<T><Plural n={1} {...forms} /></T>', 'let forms;')
    ).toEqual([
      'Spread props are not supported on <Plural> because its branches must be known at build time',
    ]);
    expect(
      errorsFor('<T><Ordinal n={1} {...forms} /></T>', 'let forms;')
    ).toEqual([
      'Spread props are not supported on <Ordinal> because its branches must be known at build time',
    ]);
    expect(
      errorsFor(
        '<T><Select value={s} {...branches}>Fallback</Select></T>',
        'let s, branches;'
      )
    ).toEqual([
      'Spread props are not supported on <Select> because its branches must be known at build time',
    ]);
    expect(
      analyzeSvelteSource(
        `<script>import { T, Select as Choice } from 'gt-svelte'; let s, b;</script>
<T><Choice value={s} {...b}>x</Choice></T>`,
        { parse }
      ).errors.map((error) => error.whatHappened)
    ).toEqual([
      'Spread props are not supported on <Choice> because its branches must be known at build time',
    ]);
  });

  it('rejects let: directives', () => {
    expect(
      errorsFor(
        '<T><List let:item>Item <Var>{item}</Var></List></T>',
        "import List from './List.svelte';"
      )
    ).toEqual(['let: directives are not supported inside <T>']);
  });

  it('accepts names that Object.prototype also has', () => {
    const { translations, errors } = analyzeSvelteSource(
      `<script>import { T, Select } from 'gt-svelte'; let s;</script>
<T><Select value={s}>{#snippet constructor()}C{/snippet}{#snippet toString()}S{/snippet}Other</Select></T>`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(Object.keys((translations[0].source as JsxElement).d!.b!)).toEqual([
      'constructor',
      'toString',
      'other',
    ]);
  });

  it('rejects an other branch, whose content is the children', () => {
    expect(
      errorsFor('<T><Plural n={n} one="One" other="Many" /></T>', 'let n = 1;')
    ).toEqual([
      '<Plural> has no other branch. Write the fallback as its children',
    ]);
    expect(
      errorsFor(
        '<T><Ordinal n={n} one="1st">{#snippet other()}nth{/snippet}</Ordinal></T>',
        'let n = 1;'
      )
    ).toEqual([
      '<Ordinal> has no other branch. Write the fallback as its children',
    ]);
    expect(
      errorsFor(
        '<T><Select value={s} a="A">{#snippet other()}B{/snippet}</Select></T>',
        'let s;'
      )
    ).toEqual([
      '<Select> has no other branch. Write the fallback as its children',
    ]);
  });

  it('rejects branches named __proto__', () => {
    const problem = '"__proto__" cannot be used as a branch name';
    expect(
      errorsFor('<T><Select value={s} __proto__="P">x</Select></T>', 'let s;')
    ).toEqual([problem]);
    expect(
      errorsFor(
        '<T><Select value={s}>{#snippet __proto__()}P{/snippet}x</Select></T>',
        'let s;'
      )
    ).toEqual([problem]);
  });

  it('rejects reserved identifiers', () => {
    const reserved =
      'Identifiers starting with "__gt_" are reserved for the gt-svelte preprocessor';
    expect(errorsFor('<T>a</T>', 'let __gt_x;')).toEqual([reserved]);
    expect(errorsFor('<T>a {__gt_x}</T>')).toEqual([reserved]);
    expect(errorsFor('{#snippet __gt_s()}x{/snippet}<T>a</T>')).toEqual([
      reserved,
    ]);
    expect(
      errorsFor('<T>a</T>', 'let o = { __gt_key: 1 }; o.__gt_key;')
    ).toEqual([]);
  });

  it('allows the reserved prefix in text, strings, and comments', () => {
    expect(
      errorsFor(
        `<T>Rename __gt_old</T><!-- __gt_note --><p title="__gt_">x</p>`,
        "const label = '__gt_label'; // __gt_comment"
      )
    ).toEqual([]);
  });

  it.each(['<Count name="n" />', '<Count>{n}</Count>', '<Count value={n} />'])(
    'rejects props or children on %s inside and outside <T>',
    (markup) => {
      const source = `<script>import { T, N as Count, Ordinal } from 'gt-svelte';</script>
        <T><Ordinal n={2}>${markup}th</Ordinal></T>${markup}`;
      const result = analyzeSvelteSource(source, { parse });
      expect(result.errors.map((error) => error.whatHappened)).toEqual([
        'Found props or children on a gt-svelte <N> component',
        'Found props or children on a gt-svelte <N> component',
      ]);
      expect(result.translations).toEqual([]);
      expect(transform(source)?.errors).toEqual(result.errors);
    }
  );

  it('rejects variable children that cannot become the value', () => {
    const errorsFor = (markup: string) =>
      analyzeSvelteSource(
        `<script>import { Num, DateTime, Var } from 'gt-svelte';let x;</script>${markup}`,
        { parse }
      ).errors.map(({ whatHappened, fix }) => ({ whatHappened, fix }));
    expect(errorsFor('<p><Num>{x} items</Num></p>')).toEqual([
      {
        whatHappened:
          'The children of <Num> must be a single {expression}, which becomes its value',
        fix: 'Write <Num>{value}</Num> or <Num value={value} />',
      },
    ]);
    expect(errorsFor('<DateTime><b>{x}</b></DateTime>')).toEqual([
      expect.objectContaining({
        whatHappened:
          'The children of <DateTime> must be a single {expression}, which becomes its value',
      }),
    ]);
    expect(errorsFor('<Num value={x}>ignored</Num>')).toEqual([
      {
        whatHappened:
          '<Num> has both a "value" prop and children, so the children would be ignored',
        fix: 'Remove the "value" prop or the children',
      },
    ]);
  });

  it('reports variable children errors in the preprocessor output', () => {
    const result = transform(
      `<script>import { Num } from 'gt-svelte';let x;</script>\n<Num>\n  {x}{x}</Num>`
    );
    expect(result?.errors).toEqual([
      expect.objectContaining({
        location: expect.objectContaining({ line: 3, column: 2 }),
      }),
    ]);
  });

  it.each([
    ['\\n', '\n'],
    ['\\r\\n', '\r\n'],
    ['\\r', '\r'],
  ])('reports locations in files with %s line endings', (_label, eol) => {
    const source = `<script>
  import { T } from 'gt-svelte';
  let x = 1;
</script>

<T>
  Hello
  {x}
</T>
<p>{gt}</p>`.replace(/\n/g, eol);
    const { errors, translations } = analyzeSvelteSource(source, {
      parse,
      surroundingLineCount: 1,
    });
    expect(errors[0].location).toMatchObject({ line: 8, column: 2 });
    expect(translations).toEqual([]);
    const fixed = analyzeSvelteSource(
      source
        .replace('{ T }', '{ T, msg }')
        .replace('{x}', '<b>x</b>')
        .replace('{gt}', "{msg('Hi')}"),
      { parse, surroundingLineCount: 1 }
    );
    expect(fixed.strings[0].location).toMatchObject({ line: 10, column: 4 });
    expect(fixed.translations[0].sourceCode).toEqual({
      before: '',
      target: '<T>\n  Hello\n  <b>x</b>\n</T>',
      after: "<p>{msg('Hi')}</p>",
    });
  });
});

describe('message extraction', () => {
  it('tracks aliased hooks, tags and helpers across scripts and markup', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script module>
  import { msg as register, plural as p } from 'gt-svelte';
  export const title = register({ context: 'title' })\`News\`;
</script>
<script>
  import { useGT as use, tx as translate } from 'gt-svelte';
  import * as gt from 'gt-svelte';
  const t = use();
  const label = t;
  const save = label({ maxChars: 20, requiresReview: true });
  const status = translate\`Runtime only\`;
</script>
<p title={save\`Save\`}>{label\`Hello, \${{ name }}!\`}</p>
{t\`\${p({ count }, { one: 'One', other: gt.part\`\${gt.n} items\` })}\`}
{gt.msg({ context: 'footer' })\`Total: \${gt.num({ price }, { style: 'currency', currency: 'USD' })}\`}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(
      strings.map(({ source, metadata }) => ({ source, metadata }))
    ).toEqual([
      { source: 'News', metadata: { context: 'title' } },
      { source: 'Save', metadata: { maxChars: 20, requiresReview: true } },
      { source: ['Hello, ', ['name'], '!'], metadata: {} },
      {
        source: [['count', 'plural', { one: 'One', other: [0, ' items'] }]],
        metadata: {},
      },
      {
        source: ['Total: ', ['price', 'number', 'currency']],
        metadata: { context: 'footer' },
      },
    ]);
    for (const { source, metadata, hash, dataFormat } of strings) {
      expect(dataFormat).toBe('MESSAGE_TREE');
      expect(hash).toBe(hashSource({ source, dataFormat, ...metadata }));
    }
  });

  it('extracts direct and configured hook tags without treating the hook as options', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script>
  import { useGT, getGT as get, num as number } from 'gt-svelte';
  import * as gt from 'gt-svelte';
  const save = gt.useGT()({ context: 'btn', maxChars: -12 });
  async function title() { return (await get('fr'))\`Title\`; }
  function ignored(useGT) { return useGT()\`Shadowed\`; }
</script>
{useGT()\`Hello\`}
{useGT()({ context: 'btn' })\`Save\`}
{#each rows as gt}
  {gt.useGT()({ context: 'ignored' })\`Shadowed\`}
  {save\`Save \${number({ count })}\`}
{/each}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(
      strings.map(({ source, metadata }) => ({ source, metadata }))
    ).toEqual([
      { source: 'Title', metadata: {} },
      { source: 'Hello', metadata: {} },
      { source: 'Save', metadata: { context: 'btn' } },
      {
        source: ['Save ', ['count', 'number']],
        metadata: { context: 'btn', maxChars: 12 },
      },
    ]);
    for (const { source, metadata, hash } of strings) {
      expect(hash).toBe(
        hashSource({ source, dataFormat: 'MESSAGE_TREE', ...metadata })
      );
    }
  });

  it.each([
    'const cost = { cost: 3 };',
    'let cost = $state({ cost: 3 });',
    'const cost = $derived({ cost: 3 });',
    'const amount = { cost: 3 }; const cost = $derived(amount);',
  ])('matches runtime hashes with gt-i18n helpers: %s', (declaration) => {
    const { strings, errors } = analyzeSvelteSource(
      `<script>
  import { msg } from 'gt-svelte';
  import { num as fmt, msg as other } from 'gt-i18n';
  ${declaration}
  msg\`Total: \${cost}\`;
  msg\`Total: \${fmt({ cost: 3 })}\`;
  other\`Not a Svelte message\`;
</script>
{msg\`Total: \${fmt(cost)}\`}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(strings.map(({ hash }) => hash)).toEqual([
      'b70945b595d89c80',
      '858935f2e71f9a93',
      '858935f2e71f9a93',
    ]);
  });

  it('keeps unrelated and shadowed helpers ordinary', () => {
    const { strings, errors } = analyzeSvelteSource(
      `<script>
  import { msg } from 'gt-svelte';
  import { num as fmt } from 'gt-i18n';
  import { num as ordinary } from 'other';
  const cost = { cost: 3 };
  function local(cost, fmt) { return msg\`Total: \${fmt(cost)}\`; }
  function shadowed($state) {
    const cost = $state({ cost: 3 });
    return msg\`Total: \${cost}\`;
  }
  msg\`Total: \${ordinary(3)}\`;
</script>
{#each values as cost}{msg\`Total: \${cost}\`}{/each}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(strings.map(({ source }) => source)).toEqual(
      Array(4).fill(['Total: ', ['_gt_1']])
    );
  });

  it.each([
    'const cost = { ...data };',
    'const cost = { cost: 3 }; cost.tax = 1;',
    'const cost = { cost: 3 }; change(cost);',
    'let cost = $state({ cost: 3 }); cost.tax = 1;',
    'const cost = { cost: 3 }; [, { tax: cost.tax }] = data;',
    'const cost = $derived({ ...data });',
    'let cost = { cost: 3 }; cost = { tax: 1 };',
  ])(
    'rejects ambiguous stored objects without guessing a hash: %s',
    (declaration) => {
      const { strings, errors } = analyzeSvelteSource(
        `<script>
  import { msg } from 'gt-svelte';
  ${declaration}
  msg\`Total: \${cost}\`;
</script>`,
        { parse }
      );
      expect(strings).toEqual([]);
      expect(errors.map(({ whatHappened }) => whatHappened)).toEqual([
        expect.stringContaining('inline'),
      ]);
    }
  );

  it('follows a local tag parameter without leaking into other functions', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script>
  import { useGT } from 'gt-svelte';
  const t = useGT();
  function heading(t) { return t\`Title\`; }
  function unrelated(t) { return t\`Not a message\`; }
  heading(t);
  unrelated(String.raw);
</script>`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(strings.map(({ source }) => source)).toEqual(['Title']);
  });

  it('follows tags through earlier calls across multiple local functions', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script>
  import { useGT } from 'gt-svelte';
  function heading(t) { return t\`Title\`; }
  function nav(t) { return heading(t); }
  function page(t) { return nav(t); }
  const t = useGT();
  page(t);
</script>`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(strings.map(({ source }) => source)).toEqual(['Title']);
  });

  it('warns instead of choosing between forwarded configurations', () => {
    const { strings, warnings } = analyzeSvelteSource(
      `<script>
  import { msg } from 'gt-svelte';
  const heading = (tag) => tag\`Title\`;
  heading(msg({ context: 'first' }));
  heading(msg({ context: 'second' }));
</script>`,
      { parse }
    );
    expect(strings).toEqual([]);
    expect(warnings).toMatchObject([{ fix: expect.stringContaining('const') }]);
  });

  it.each([
    "label = msg({ context: 'new' });",
    "[label] = [msg({ context: 'new' })];",
    "({ tag: label } = { tag: msg({ context: 'new' }) });",
  ])('drops stale tag options after reassignment: %s', (assignment) => {
    const { strings, warnings } = analyzeSvelteSource(
      `<script>
  import { msg } from 'gt-svelte';
  let label = msg({ context: 'old' });
  ${assignment}
  label\`Title\`;
</script>`,
      { parse }
    );
    expect(strings).toEqual([]);
    expect(warnings).toMatchObject([{ fix: expect.stringContaining('const') }]);
  });

  it('reports stored placeholders instead of extracting anonymous values', () => {
    const { strings, errors } = analyzeSvelteSource(
      `<script>
  import { useGT, num, part } from 'gt-svelte';
  const t = useGT();
  const formatted = num({ price });
  const total = part\`Total \${formatted}\`;
  function title(formatted) { return t\`Title \${formatted}\`; }
</script>
{t\`Total \${formatted}\`}
{t\`Summary: \${total}\`}`,
      { parse }
    );
    expect(strings.map(({ source }) => source)).toEqual([
      ['Title ', ['_gt_1']],
    ]);
    expect(errors.map(({ location }) => location.line)).toEqual([8, 9]);
    for (const error of errors) expect(error.whatHappened).toContain('inline');
  });

  it('distinguishes literal msg results from configured tags', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script>
  import { useGT, msg } from 'gt-svelte';
  const t = useGT();
  const label = msg('Save');
  const button = msg({ context: 'button' });
</script>
{t\`Press \${{ label }}\`}
{button\`Close\`}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(
      strings.map(({ source, metadata }) => ({ source, metadata }))
    ).toEqual([
      { source: 'Save', metadata: {} },
      { source: ['Press ', ['label']], metadata: {} },
      { source: 'Close', metadata: { context: 'button' } },
    ]);
  });

  it('recognizes only SPA imports of t and never extracts m', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script lang="ts">
  import { t as invalid, type msg as typeOnly, msg } from 'gt-svelte';
  import * as gt from 'gt-svelte';
  import { t as translate, m } from 'gt-svelte/spa';
  import * as spa from 'gt-svelte/spa';
  invalid\`No\`; gt.t\`No\`; typeOnly\`No\`; spa.msg\`No\`;
  translate\`SPA\`; spa.t\`Namespace\`;
  const title = msg('Literal {braces}');
</script>
{m(title)}{spa.m(msg\`Nested\`)}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(strings.map(({ source }) => source)).toEqual([
      'SPA',
      'Namespace',
      'Literal {braces}',
      'Nested',
    ]);
  });

  it('respects module, instance, function and template scopes', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script module>
  import * as gt from 'gt-svelte';
  const t = String.raw;
  t\`Module\`; msg\`Instance only\`;
  function example() {
    const t = gt.useGT();
    const local = t;
    return local\`Local\`;
  }
</script>
<script>
  import { msg } from 'gt-svelte';
  const t = gt.useGT();
  function ignored(t, { msg }) { t\`Param\`; msg('Param'); }
  const fn = gt => gt.msg\`Other\`;
  { const t = String.raw; t\`Block\`; }
  local\`Outside\`;
</script>
{#each values as { t }}{t\`Each\`}{:else}{t\`Empty\`}{/each}
{#snippet show(t)}{t\`Snippet\`}{/snippet}
{#await promise then msg}{msg\`Then\`}{/await}
{#if value}{@const t = String.raw}{t\`Shadowed\`}{/if}
{t\`Instance\`}{gt.msg\`From module\`}`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(strings.map(({ source }) => source)).toEqual([
      'Local',
      'Empty',
      'Instance',
      'From module',
    ]);
  });

  it('skips legacy calls and dynamic msg arguments with locations', () => {
    const { strings, errors, warnings } = analyzeSvelteSource(
      `<script>
  import { useGT, msg, tx } from 'gt-svelte';
  const t = useGT();
  t('Legacy', { $context: 'ignored' });
  tx({ context: 'dynamic' })\`Runtime only\`;
  msg(['Save', 'Close']);
  msg(dynamic);
  msg('');
</script>`,
      { parse }
    );
    expect(strings).toEqual([]);
    expect(errors).toEqual([]);
    expect(
      warnings.map(({ location }) => [location.line, location.column])
    ).toEqual([
      [4, 2],
      [6, 2],
      [7, 2],
    ]);
  });

  it('normalizes maxChars for both JSX and native messages', () => {
    const { translations, strings, errors } = analyzeSvelteSource(
      `<script>import { T, msg } from 'gt-svelte';</script>
<T maxChars={-40}>Hello</T>
<p>{msg({ maxChars: -12 })\`Short\`}</p>`,
      { parse }
    );
    expect(errors).toEqual([]);
    expect(translations[0].metadata).toEqual({ maxChars: 40 });
    expect(translations[0].hash).toBe(
      hashSource({ source: 'Hello', maxChars: 40, dataFormat: 'JSX' })
    );
    expect(strings[0].metadata).toEqual({ maxChars: 12 });
    expect(strings[0].hash).toBe(
      hashSource({ source: 'Short', maxChars: 12, dataFormat: 'MESSAGE_TREE' })
    );
  });

  it('reports invalid JSX and tag metadata without losing valid messages', () => {
    const { translations, strings, errors } = analyzeSvelteSource(
      `<script>import { T, msg } from 'gt-svelte';</script>
<T maxChars={1.5}>Hello</T>
<p>{msg({ maxChars: 1.5 })\`Short\`}</p>
{msg\`Valid\`}`,
      { parse }
    );
    expect(translations).toEqual([]);
    expect(strings.map(({ source }) => source)).toEqual(['Valid']);
    expect(errors.map(({ location }) => location.line)).toEqual([2, 3]);
    expect(errors[0].whatHappened).toBe(
      'The "maxChars" prop on <T> must be a static integer'
    );
  });

  it('includes source code context when asked', () => {
    const source = `<script>
  import { T, useGT } from 'gt-svelte';
  const t = useGT();
</script>
<p>before</p>
<T>
  Hello
</T>
<p>{t\`Bye\`}</p>
<p>after</p>`;
    const { translations, strings } = analyzeSvelteSource(source, {
      parse,
      surroundingLineCount: 1,
    });
    expect(translations[0].sourceCode).toEqual({
      before: '<p>before</p>',
      target: '<T>\n  Hello\n</T>',
      after: '<p>{t`Bye`}</p>',
    });
    expect(strings[0].sourceCode).toEqual({
      before: '</T>',
      target: '<p>{t`Bye`}</p>',
      after: '<p>after</p>',
    });
    expect(
      analyzeSvelteSource(source, { parse }).translations[0]
    ).not.toHaveProperty('sourceCode');
  });
});

describe('files saved with a UTF-8 byte order mark', () => {
  // svelte/compiler's parse() strips a leading byte order mark, but
  // `vite dev` passes it to preprocessors.
  const BOM = '﻿';
  const SOURCE = `<script>
  import { T, Var } from 'gt-svelte';
  let name = 'Ada';
</script>

<T>
  Hello <b>dear</b> <Var>{name}</Var>!
</T>
`;

  it('transforms like the same file without a byte order mark', () => {
    const withBom = transform(BOM + SOURCE, true);
    expect(withBom?.errors).toEqual([]);
    expect(withBom?.code).toBe(BOM + transform(SOURCE, true)?.code);
    expect(withBom?.code).toContain('<T _hash=');
    expect(() => compile(withBom!.code, { generate: 'server' })).not.toThrow();
  });

  it('reports the same hash and location as without a byte order mark', () => {
    const [withBom] = analyzeSvelteSource(BOM + SOURCE, { parse }).translations;
    const [without] = analyzeSvelteSource(SOURCE, { parse }).translations;
    expect(withBom.hash).toBe(without.hash);
    expect(withBom.location).toEqual({
      line: 6,
      column: 0,
      offset: without.location.offset + 1,
    });
  });

  it('reports the same error location as without a byte order mark', () => {
    const invalid = SOURCE.replace('<b>dear</b>', '{name}');
    const [withBom] = analyzeSvelteSource(BOM + invalid, { parse }).errors;
    const [without] = analyzeSvelteSource(invalid, { parse }).errors;
    expect(without.location).toMatchObject({ line: 7, column: 8 });
    expect(withBom.location).toMatchObject({ line: 7, column: 8 });
  });
});
