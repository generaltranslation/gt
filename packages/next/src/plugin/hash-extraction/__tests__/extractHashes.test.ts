import { expect, it } from 'vitest';
import { extractHashes } from '../extractHashes';

const shared = 'abcdef0011223301';
const otherHash = 'abcdef0011223302';

it('reads minified Turbopack JSX, local tags, and detached message imports', () => {
  const chunk = `(globalThis.TURBOPACK ||= []).push([71838, a => {
    var b = a.i(64192), d = a.i(40838), f = a.i(37333);
    function h(a,c){return (0,b.jsxs)("div",{children:[
      a({context:"button",$_hash:"${otherHash}"})\`Save\`,
      c((0,f.b)({$_hash:"${shared}"})\`Deferred text\`),
      (0,b.jsx)(d.T,{_hash:"${shared}",children:"Component text"}),
      a({$_hash:"${shared}"})\`Deferred text\`,
      (0,b.jsx)(d.T,{_hash:"${shared}",children:"Component text"})
    ]})}
  }])`;
  expect(extractHashes(chunk)).toEqual([
    { hash: shared, type: 'MSG_FUNCTION' },
    { hash: shared, type: 'T_COMPONENT' },
    { hash: shared, type: 'T_FUNCTION' },
    { hash: otherHash, type: 'T_FUNCTION' },
  ]);
});

it.each([
  ['msg', 'msg'],
  ['namespace', 'gt.msg'],
  ['brackets', 'gt["msg"]'],
  ['detached import', '(0,f.msg)'],
])('recognizes %s message templates', (_, callee) => {
  expect(extractHashes(`${callee}({"$_hash":'${shared}'})\`Hello\``)).toEqual([
    { hash: shared, type: 'MSG_FUNCTION' },
  ]);
});

it('follows ESM and CommonJS msg bindings without confusing a sibling module’s local tag', () => {
  const source = `
    import { msg as m } from 'gt-next';
    m({$_hash:"${shared}"})\`Message\`;
    function first(a) {
      let {msg:f}=a.r(123);
      return f({$_hash:"abcdef0011223313"})\`Message\`;
    }
    function second(f) {
      return f({$_hash:"${otherHash}"})\`Local\`;
    }`;
  expect(extractHashes(source)).toEqual([
    { hash: shared, type: 'MSG_FUNCTION' },
    { hash: otherHash, type: 'T_FUNCTION' },
    { hash: 'abcdef0011223313', type: 'MSG_FUNCTION' },
  ]);
});

it('identifies an alias of a mangled Turbopack namespace export', () => {
  const source = `var f=a.i(37333);function render(props) {
    const k=f.b, l=props.b;
    return [k({$_hash:"${shared}"})\`Deferred\`, l({$_hash:"${otherHash}"})\`Local\`];
  }`;
  expect(extractHashes(source)).toEqual([
    { hash: shared, type: 'MSG_FUNCTION' },
    { hash: otherHash, type: 'T_FUNCTION' },
  ]);
});

it.each([
  'a.t({$_hash:"HASH"})`Prop`',
  '(0,h.t)({$_hash:"HASH"})`Imported tag`',
  '(0,h.b)({$_hash:"HASH",$_t:1})`Marked`',
  '(0,h.b)({$_tree:["Hi ",["name"]],"$_hash":"HASH"}, {name})',
  't({$_hash:`HASH`,$_tree:"Save"})',
])('recognizes t in %s', (source) => {
  expect(extractHashes(source.replace('HASH', shared))).toEqual([
    { hash: shared, type: 'T_FUNCTION' },
  ]);
});

it.each([
  '<T _hash="HASH">Hello</T>',
  'React.createElement(T,{"_hash":"HASH"},"Hello")',
  'jsxDEV(T,{children:"Hi",_hash:`HASH`})',
  'a(b.T,{["_hash"]:"HASH"})',
])('recognizes the component prop in %s', (source) => {
  expect(extractHashes(source.replace('HASH', shared))).toEqual([
    { hash: shared, type: 'T_COMPONENT' },
  ]);
});

it('ignores strings, comments, regexps, unrelated data and dynamic values', () => {
  const chunk = [
    '// t({$_hash:"HASH"})`Hello`',
    '/* jsx(T,{_hash:"HASH"}) */',
    'const x=\'msg({$_hash:"HASH"})`Hi`\';',
    'const y=`jsx(T,{_hash:"HASH"})`;',
    'const pattern=/\\$_hash:"HASH"/;',
    'const data={$_hash:"HASH",_hash:"HASH"};',
    'other(value,{_hash:"HASH"});',
    't({$_hash:dynamic})`Dynamic`;',
    't({$_hash:`HASH${suffix}`})`Dynamic`;',
    'jsx(T,{_hash:"HASH00"});',
    'msg({$_hash:"not-a-hash"})`Invalid`;',
  ]
    .join('\n')
    .replaceAll('HASH', shared);
  expect(extractHashes(chunk)).toEqual([]);
});

it('keeps hashes when a lazy CommonJS chunk has lost the msg binding', () => {
  const chunk = `a.s(["lazy",0,function(){return bU({$_hash:"${shared}"})\`Lazy label\`},
    "unused",0,function(){return bU({$_hash:"${otherHash}"})\`Lazy unused\`}],85250)`;
  expect(extractHashes(chunk)).toEqual([
    { hash: shared, type: 'T_FUNCTION' },
    { hash: otherHash, type: 'T_FUNCTION' },
  ]);
});
