//! Expected hashes come from the compiler's injectTaggedTemplateHash (Babel) on the same sources.

use super::inject_tagged_template_hashes;
use swc_core::common::{sync::Lrc, FileName, Globals, Mark, SourceMap, GLOBALS};
use swc_core::ecma::ast::*;
use swc_core::ecma::codegen::{to_code_default, Node};
use swc_core::ecma::parser::{EsSyntax, Parser, StringInput, Syntax, TsSyntax};
use swc_core::ecma::transforms::base::resolver;
use swc_core::ecma::visit::{Visit, VisitMutWith, VisitWith};

fn parse(source: &str) -> Program {
  let syntax = Syntax::Typescript(TsSyntax {
    tsx: true,
    ..Default::default()
  });
  parse_with(syntax, source).unwrap_or_else(|error| panic!("{error}"))
}

/// JavaScript with JSX, as the plugin sees a file once the host has stripped its types.
fn parse_js(source: &str) -> Program {
  try_parse_js(source).unwrap_or_else(|error| panic!("{error}"))
}

fn try_parse_js(source: &str) -> Result<Program, String> {
  let syntax = Syntax::Es(EsSyntax {
    jsx: true,
    ..Default::default()
  });
  parse_with(syntax, source)
}

fn parse_with(syntax: Syntax, source: &str) -> Result<Program, String> {
  let cm: Lrc<SourceMap> = Default::default();
  let file = cm.new_source_file(FileName::Anon.into(), source.to_string());
  let mut parser = Parser::new(syntax, StringInput::from(&*file), None);
  let module = parser
    .parse_module()
    .map_err(|error| format!("{error:?}"))?;
  match parser.take_errors().first() {
    Some(error) => Err(format!("{error:?}")),
    None => Ok(Program::Module(module)),
  }
}

fn code(node: &impl Node) -> String {
  to_code_default(Default::default(), None, node)
}

/// The program before and after the pass, resolved as the plugin host resolves it.
fn transform(source: &str) -> (Program, Program) {
  transform_program(parse(source))
}

fn transform_program(mut program: Program) -> (Program, Program) {
  GLOBALS.set(&Globals::new(), || {
    let unresolved_mark = Mark::new();
    program.visit_mut_with(&mut resolver(unresolved_mark, Mark::new(), true));
    let before = program.clone();
    inject_tagged_template_hashes(&mut program, unresolved_mark);
    (before, program)
  })
}

/// Each tagged template's injected hash, tag and template, in source order.
#[derive(Default)]
struct Templates(Vec<(Option<String>, String, String)>);

impl Visit for Templates {
  fn visit_tagged_tpl(&mut self, template: &TaggedTpl) {
    let hash = template
      .tag
      .as_call()
      .and_then(|call| {
        let props = &call.args.first()?.expr.unwrap_parens().as_object()?.props;
        props.iter().find_map(|prop| {
          let kv = prop.as_prop()?.as_key_value()?;
          (kv.key.as_ident()?.sym == "$_hash").then_some(kv)
        })
      })
      .and_then(|kv| Some(kv.value.as_lit()?.as_str()?.value.as_str()?.to_string()));
    self
      .0
      .push((hash, code(&*template.tag), quasis(&template.tpl)));
    template.visit_children_with(self);
  }
}

/// A template's own text, without the templates in its holes.
fn quasis(tpl: &Tpl) -> String {
  let raw: Vec<&str> = tpl.quasis.iter().map(|quasi| &*quasi.raw).collect();
  raw.join("${}")
}

fn templates(program: &Program) -> Vec<(Option<String>, String, String)> {
  let mut templates = Templates::default();
  program.visit_with(&mut templates);
  templates.0
}

fn check(source: &str, expected: &[Option<&str>]) {
  let hashes = checked_hashes(transform(source));
  assert_eq!(
    hashes.iter().map(Option::as_deref).collect::<Vec<_>>(),
    expected
  );
}

/// Each template's injected hash, once each template and each unhashed tag is checked unchanged.
fn checked_hashes((before, after): (Program, Program)) -> Vec<Option<String>> {
  let (before, after) = (templates(&before), templates(&after));
  assert_eq!(before.len(), after.len());
  for ((_, tag_before, tpl_before), (hash, tag_after, tpl_after)) in before.iter().zip(&after) {
    assert_eq!(tpl_before, tpl_after);
    if hash.is_none() {
      assert_eq!(tag_before, tag_after);
    }
  }
  after.into_iter().map(|(hash, ..)| hash).collect()
}

fn assert_output(source: &str, expected: &str) {
  assert_eq!(code(&transform(source).1), code(&parse(expected)));
}

#[test]
fn wraps_a_bare_tag_in_an_options_call() {
  assert_output(
    "import { useGT } from 'gt-next';\nconst t = useGT();\nt`Hello, world!`;",
    "import { useGT } from 'gt-next';\nconst t = useGT();\nt({ $_hash: \"ff19a862f1879cc3\", $_t: 1 })`Hello, world!`;",
  );
}

#[test]
fn appends_the_hash_as_the_last_option() {
  assert_output(
    "import { useGT } from 'gt-next';\nconst t = useGT();\nt({ context: 'button' })`Save`;",
    "import { useGT } from 'gt-next';\nconst t = useGT();\nt({ context: 'button', $_hash: \"3638c6269a914b05\", $_t: 1 })`Save`;",
  );
}

/// A msg, which m() renders away from its call, and a t whose part adds text to its head carry no `$_t`.
#[test]
fn marks_only_a_t_whose_head_starts_its_message() {
  assert_output(
    "import { msg, useGT, part } from 'gt-next';\nconst t = useGT();\nmsg`Hello`;\nt`a ${part`b ${{ c: x }} d`} e`;",
    "import { msg, useGT, part } from 'gt-next';\nconst t = useGT();\nmsg({ $_hash: \"3621e454d7345edc\" })`Hello`;\nt({ $_hash: \"4f89eb58a365b5cf\" })`a ${part`b ${{ c: x }} d`} e`;",
  );
}

/// A t that every call of a function in its file passes is marked as the t it is; the
/// compiler's CALLBACK_CASES, in the parity corpus, cover each shape against Babel.
#[test]
fn marks_a_t_passed_to_a_function_of_its_file() {
  assert_output(
    "import { useGT } from 'gt-next';\nconst labels = { packed: (t) => t`Packed today` };\nfunction C() { const t = useGT(); return labels.packed(t); }",
    "import { useGT } from 'gt-next';\nconst labels = { packed: (t) => t({ $_hash: \"979b1a54c88b455f\", $_t: 1 })`Packed today` };\nfunction C() { const t = useGT(); return labels.packed(t); }",
  );
}

#[test]
fn maps_arguments_past_an_erased_this_parameter() {
  check(
    "import { useGT } from 'gt-next';\nfunction format(this: void, raw: any, tr: any) { return [raw`Raw`, tr`Tr`]; }\nexport function C() { const t = useGT(); return format(String.raw, t); }",
    &[None, Some("f9dc5cbef2c29878")],
  );
}

/// The shared wire-format fixtures, as the compiler's fixture parity test runs them.
#[test]
fn wire_format_fixtures() {
  let fixtures: Vec<serde_json::Value> = serde_json::from_str(include_str!(
    "../../../../test-fixtures/message-tree-wire-format.json"
  ))
  .unwrap_or_default();
  assert_eq!(fixtures.len(), 25);
  for fixture in fixtures {
    let template = fixture["template"].as_str().unwrap_or_default();
    let source = format!(
      "import {{ useGT, plural, ordinal, select, num, date, time, part, n, derive }} from 'gt-next';\n\
       const first = 'Ada', second = 'Grace', count = 2, role = 'admin', price = 9.5, name = 'Ada';\n\
       const due = new Date(0);\n\
       export function C() {{\n  const t = useGT();\n  return {template};\n}}\n"
    );
    let (_, after) = transform(&source);
    let skipped = ["derive(", "num(", "date(", "time(", "${name}", "${first}"];
    let expected = (!skipped.iter().any(|s| template.contains(s)))
      .then(|| fixture["hash"].as_str().unwrap_or_default().to_string());
    assert_eq!(templates(&after)[0].0, expected, "{}", fixture["name"]);
  }
}

#[test]
fn plain() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`Hello, world!`;
}
"#,
    &[Some("ff19a862f1879cc3")],
  );
}

#[test]
fn empty() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t``;
}
"#,
    &[Some("8d85a679400a8951")],
  );
}

#[test]
fn context() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ context: 'button' })`Save`;
}
"#,
    &[Some("3638c6269a914b05")],
  );
}

#[test]
fn max_chars() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ maxChars: 10 })`Save`;
}
"#,
    &[Some("c0d63de9f850226b")],
  );
}

#[test]
fn negative_max_chars() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ maxChars: -10 })`Save`;
}
"#,
    &[Some("c0d63de9f850226b")],
  );
}

#[test]
fn requires_review() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ requiresReview: true })`Save`; t({ requiresReview: false })`Save`;
}
"#,
    &[Some("af0bb6b04f6c2ca5"), Some("ab72d114d0d156a9")],
  );
}

#[test]
fn all_options() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ context: `menu`, maxChars: 5, requiresReview: true })`Open`;
}
"#,
    &[Some("363c4411a32a7a3f")],
  );
}

#[test]
fn empty_context() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ context: '' })`Save`;
}
"#,
    &[Some("ab72d114d0d156a9")],
  );
}

#[test]
fn duplicate_options() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ context: 'a', context: 'b', maxChars: 1, maxChars: (2) })`Save`;
}
"#,
    &[Some("387d8fa6f579aa11")],
  );
}

#[test]
fn huge_max_chars() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ maxChars: 1e21 })`a`; t({ maxChars: -0 })`b`;
}
"#,
    &[Some("7a42121579dacc0d"), Some("10bd277c4910d3b3")],
  );
}

#[test]
fn non_integer_max_chars() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ maxChars: 1.5 })`x`;
}
"#,
    &[None],
  );
}

#[test]
fn unknown_option() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ id: 'x' })`x`;
}
"#,
    &[None],
  );
}

#[test]
fn string_option_key() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ 'context': 'x' })`x`;
}
"#,
    &[None],
  );
}

#[test]
fn shorthand_context() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const context = 'c';
 t({ context })`x`;
}
"#,
    &[None],
  );
}

#[test]
fn non_literal_review() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ requiresReview: !0 })`x`;
}
"#,
    &[None],
  );
}

#[test]
fn two_option_args() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ context: 'a' }, {})`x`;
}
"#,
    &[None],
  );
}

#[test]
fn spread_options() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t(...[{ context: 'a' }])`x`;
}
"#,
    &[None],
  );
}

#[test]
fn parenthesized() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t(({ context: 'c' }))`x`; (t)`y`;
}
"#,
    &[Some("2154ebd6036870c0"), Some("a994f14d42821124")],
  );
}

#[test]
fn named() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`Hello, ${{ name: props.name }}! ${{ x }}`;
}
"#,
    &[Some("bd9ac97db5ff3048")],
  );
}

#[test]
fn named_keys() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${{ 'first': x }} ${{ 1: x }} ${{ ñame: x }}`;
}
"#,
    &[Some("d5293626bf4d7d31")],
  );
}

#[test]
fn invalid_name() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${{ 'a b': x }}`; t`${{ _gt_1: x }}`; t`${{ __proto__: x }}`; t`${{ a: x, b: x }}`; t`${{ [x]: x }}`; t`${{ 1.5: x }}`;
}
"#,
    &[None, None, None, None, None, None],
  );
}

#[test]
fn anonymous_literals() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${5} ${'x'} ${null} ${true} ${10n} ${`tpl ${x}`}`;
}
"#,
    &[Some("a39fd14aad8e2766")],
  );
}

#[test]
fn regex() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${/x/}`;
}
"#,
    &[None],
  );
}

#[test]
fn operators() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${x + 1} ${-x} ${typeof x} ${!x} ${x in obj} ${x++}`;
}
"#,
    &[Some("a39fd14aad8e2766")],
  );
}

#[test]
fn const_and_let() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const one = 5;
 let v = 1;
 v = 2;
 v += 3;
 v++;
 let u;
 u ??= 'a';
 t`${one} ${v} ${u}`;
}
"#,
    &[None],
  );
}

#[test]
fn let_object_assigned() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
let w = 1;
 w = {};
 t`${w}`;
}
"#,
    &[None],
  );
}

#[test]
fn let_destructuring_assigned() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
let w = 1;
 [w] = [2];
 t`${w}`;
}
"#,
    &[None],
  );
}

#[test]
fn for_of() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
for (const item of items) t`${item}`;
}
"#,
    &[None],
  );
}

#[test]
fn for_in() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
for (const k in obj) t`${k}`;
}
"#,
    &[None],
  );
}

#[test]
fn conditional() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const a = 2;
 t`${flag ? 'a' : 'b'} ${a ?? 1} ${a || (a && 'b')}`;
}
"#,
    &[None],
  );
}

#[test]
fn logical_unproven() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${x || 'a'}`;
}
"#,
    &[None],
  );
}

#[test]
fn conditional_unproven() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${flag ? x : 'b'}`;
}
"#,
    &[None],
  );
}

#[test]
fn new_date() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${new Date()} ${new Date}`;
}
"#,
    &[Some("00b5793964dc0b7a")],
  );
}

#[test]
fn shadowed_date() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const Date = obj;
 t`${new Date()}`;
}
"#,
    &[None],
  );
}

#[test]
fn undefined() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${undefined} ${void 0}`;
}
"#,
    &[Some("00b5793964dc0b7a")],
  );
}

#[test]
fn shadowed_undefined() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const undefined = obj;
 t`${undefined}`;
}
"#,
    &[None],
  );
}

#[test]
fn sequence_and_assignment() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
let z;
 t`${(0, 'a')} ${(z = 'q')} ${(z ||= 'r')}`;
}
"#,
    &[None],
  );
}

#[test]
fn eval() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const k = 1;
 eval('');
 t`${k}`;
}
"#,
    &[None],
  );
}

#[test]
fn var_redeclared() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
var r = 1;
 var r = 2;
 t`${r}`;
}
"#,
    &[None],
  );
}

#[test]
fn param_redeclared() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
function f(pp) { var pp = 1; return t`${pp}`; }
}
"#,
    &[None],
  );
}

#[test]
fn function_redeclared() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
var fd = 1;
 function fd() {}
 t`${fd}`;
}
"#,
    &[None],
  );
}

#[test]
fn destructured() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const { dd } = obj;
 t`${dd}`;
}
"#,
    &[None],
  );
}

#[test]
fn typescript() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const tsv = 1;
 t`${tsv as number} ${(tsv satisfies number)!}`;
}
"#,
    &[None],
  );
}

#[test]
fn typescript_context() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t({ context: 'c' as string })`x`;
}
"#,
    &[None],
  );
}

#[test]
fn plural() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const count = 2;
 t`You have ${plural(count, { one: 'one item', '=0': 'no items', other: part`${n} items` })}.`;
}
"#,
    &[None, None],
  );
}

#[test]
fn plural_named() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${plural({ count: x }, { one: part`${n} item`, 1: 'exactly', '=-1': 'minus' })}`;
}
"#,
    &[Some("def69d76e0dd4afb"), None],
  );
}

#[test]
fn plural_invalid_key() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${plural({ count: x }, { '=01': 'x' })}`;
}
"#,
    &[None],
  );
}

#[test]
fn ordinal() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${ordinal({ place: x }, { one: part`${n}st`, two: part`${n}nd`, few: part`${n}rd`, other: part`${n}th` })}`;
}
"#,
    &[Some("74a2b35793aafc34"), None, None, None, None],
  );
}

#[test]
fn select() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${select({ gender: x }, { male: 'He', female: `She` })} left`;
}
"#,
    &[Some("8d12532176427d0d")],
  );
}

#[test]
fn select_pound() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${select({ g: x }, { a: part`${n}` })}`;
}
"#,
    &[None, None],
  );
}

#[test]
fn select_unicode_keys() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${select({ v: x }, { 'ａ': 'x', '😀': 'y', b: 'z' })}`;
}
"#,
    &[Some("5c483b8d6d71f7aa")],
  );
}

#[test]
fn nested_part() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${plural(5, { one: part`${'x'} ${{ who: x }}`, other: part`${n} ${5} ${select({ g: x }, { a: part`deep ${7}` })}` })} ${'end'}`;
}
"#,
    &[Some("b57dd22065fd9cb6"), None, None, None],
  );
}

#[test]
fn top_level_pound() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${n}`;
}
"#,
    &[None],
  );
}

#[test]
fn part_top_level() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`a ${part`b ${{ c: x }} d`} e`;
}
"#,
    &[Some("4f89eb58a365b5cf"), None],
  );
}

#[test]
fn branch_template_with_hole() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${plural(x, { other: `${x}` })}`;
}
"#,
    &[None],
  );
}

#[test]
fn branch_shorthand() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const one = 'a';
 t`${plural({ c: x }, { one })}`;
}
"#,
    &[None],
  );
}

#[test]
fn plural_spread() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${plural(...items)}`;
}
"#,
    &[None],
  );
}

#[test]
fn num() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const price = 9.5;
 t`${num(price)} ${num({ price: x }, { style: 'currency', currency: 'USD' })} ${num(1, { style: 'unit', unit: 'kilometer-per-hour', unitDisplay: 'long' })} ${num(2, { style: 'percent', maximumFractionDigits: 2 })} ${num(3, { style: 'decimal' })} ${num(4, {})}`;
}
"#,
    &[None],
  );
}

#[test]
fn num_invalid() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${num(1, { unit: 'meter' })}`; t`${num(1, { foo: 1 })}`; t`${num(1, { style: 'unit', unit: 'Meter' })}`; t`${num(1, { style: 'unit' })}`; t`${num(1, { style: true })}`; t`${num(1, {}, 3)}`; t`${num(x)}`;
}
"#,
    &[None, None, None, None, None, None, None],
  );
}

#[test]
fn date_time() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${date({ d })} ${date({ d }, { style: 'medium' })} ${date({ d }, { year: 'numeric', month: 'long', day: '2-digit', fractionalSecondDigits: 3, timeZone: tz, dayPeriod: 'short' })} ${time({ d }, { hour: 'numeric', minute: '2-digit' })} ${time({ d }, { style: 'short', hourCycle: 'h23' })} ${date(new Date(), { era: 'long' })}`;
}
"#,
    &[None],
  );
}

#[test]
fn date_time_invalid() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${date({ d }, { style: 'medium', year: 'numeric' })}`; t`${time({ d }, { year: 'numeric' })}`; t`${date({ d }, { year: 'long' })}`; t`${date({ d }, { fractionalSecondDigits: 4 })}`; t`${date({ d }, { style: 'huge' })}`; t`${date({ d }, { timeZone })}`;
}
"#,
    &[None, None, None, None, None, None],
  );
}

#[test]
fn date_context_shorthand() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${date({ d }, { timeZone, calendar: tz })}`;
}
"#,
    &[None],
  );
}

#[test]
fn escapes() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`Line\nbreak \t "quoted" \\ back\`tick \u00e9 😀 \u2028 \x01 \0 ${'x'} {curly} #`;
}
"#,
    &[Some("86792a4e20653d72")],
  );
}

#[test]
fn crlf() {
  check(
    "import { useGT } from 'gt-next';\nconst t = useGT();\nt`a\r\nb\rc ${{ x }}\r\n`;",
    &[Some("a2cee68e3c5cdad4")],
  );
}

#[test]
fn multiple() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`one`;
 const s = t`two ${{ x }}`;
 return [t({ context: 'c' })`three`, s];
}
"#,
    &[
      Some("3a395b637e5a5b75"),
      Some("186067b067acb977"),
      Some("0597413c759a4066"),
    ],
  );
}

#[test]
fn shadowed_t() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
function inner() { const t = obj.other(); return t`x`; }
 function param(t) { return t`y`; }
 { const t = derive; t`z`; }
 t`outer`;
}
"#,
    &[None, None, None, Some("d5fbb02b30d071da")],
  );
}

#[test]
fn shadowed_use_gt() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
function g() { const useGT = () => obj; const t = useGT(); return t`x`; }
}
"#,
    &[None],
  );
}

#[test]
fn derive_and_dynamic() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${derive(x)}`; t`${props.name}`; t`${x}`; t`${obj.f()}`; t`${items[0]}`;
}
"#,
    &[None, None, None, None, None],
  );
}

#[test]
fn helper_shadowed() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
function h(n) { return t`${plural(x, { other: part`${n}` })}`; }
 function i() { const part = (s) => s; return t`${plural(x, { other: part`a` })}`; }
}
"#,
    &[None, None, None, None],
  );
}

#[test]
fn aliased() {
  check(
    r#"import { useGT as useT, plural as p, n as hash } from 'gt-next';
export function C(x) {
  const t = useT();
  return t`${p({ x }, { other: part`${hash} things` })}`;
}
import { part } from 'gt-i18n';
"#,
    &[Some("02a709463c6e8c21"), None],
  );
}

#[test]
fn await_use_gt() {
  check(
    r#"import { useGT } from 'gt-next';
export async function C() {
  const t = await useGT();
  return t`Hi`;
}
"#,
    &[Some("53075730e9942979")],
  );
}

#[test]
fn get_gt() {
  check(
    r#"import { useGT } from 'gt-next';
import { getGT } from 'gt-next/server';
export async function C() {
  const t = await getGT();
  return t`Hi`;
}
"#,
    &[Some("53075730e9942979")],
  );
}

#[test]
fn imported_t_and_msg() {
  // Rust leaves an imported t to the runtime; Babel: "53075730e9942979"
  check(
    r#"import { useGT } from 'gt-next';
import { t, msg } from 'gt-i18n';
t`Hi`;
msg`Hello`;
"#,
    &[None, Some("3621e454d7345edc")],
  );
}

#[test]
fn let_t() {
  check(
    r#"import { useGT } from 'gt-next';
export function C() {
  let t = useGT();
  return t`Hi`;
}
"#,
    &[None],
  );
}

#[test]
fn helper_other_source() {
  // Rust leaves these to the runtime; Babel: ["317133be55f98201"]
  check(
    r#"import { useGT } from 'gt-next';
import { plural, n } from 'gt-react';
export function C(x) {
  const t = useGT();
  return t`${plural({ x }, { other: 'x' })}`;
}
"#,
    &[None],
  );
}

#[test]
fn duplicate_branch_keys() {
  // Rust leaves these to the runtime; Babel: ["efc95775896213a9"]
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`${select({ v: x }, { a: 'x', a: 'y' })}`;
}
"#,
    &[None],
  );
}

#[test]
fn lone_surrogate() {
  // Rust leaves these to the runtime; Babel: ["020287e57a2edf71"]
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
t`\uD800`;
}
"#,
    &[None],
  );
}

#[test]
fn no_gt_next_import() {
  check(
    r#"import { useGT } from 'gt-react';
export function C() {
  const t = useGT();
  return t`Hi`;
}
"#,
    &[None],
  );
}

#[test]
fn catch_param() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
try {} catch (e) { t`${e}`; }
}
"#,
    &[None],
  );
}

#[test]
fn function_expression_name() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
const fe = function g() { var g = 1; return t`${g}`; };
}
"#,
    &[None],
  );
}

#[test]
fn class_reference() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
class K {}
 t`${K}`;
}
"#,
    &[None],
  );
}

#[test]
fn closure_assignment() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
let late = 'a';
 const set = () => { late = obj; };
 t`${late}`;
}
"#,
    &[None],
  );
}

#[test]
fn declared_without_init() {
  check(
    r#"import { useGT, plural, ordinal, select, num, date, time, part, n, derive } from 'gt-next';
export function C(props, x, items, obj, flag, d, tz) {
  const t = useGT();
let empty;
 t`${empty}`;
}
"#,
    &[None],
  );
}

#[test]
fn import_reference() {
  check(
    r#"import { useGT } from 'gt-next';
import { value } from './value';
export function C() {
  const t = useGT();
  return t`${value}`;
}
"#,
    &[None],
  );
}

/// The Babel parity corpus, which the compiler's taggedTemplateHashInjectionPass test keeps current.
#[test]
fn tagged_template_hash_fixtures() {
  let corpus: serde_json::Value = serde_json::from_str(include_str!(
    "../../../../test-fixtures/tagged-template-hashes.json"
  ))
  .unwrap_or_default();
  let values = corpus["values"].as_str().unwrap_or_default();
  let fixtures = corpus["cases"].as_array().cloned().unwrap_or_default();
  assert!(fixtures.len() > 200);
  for fixture in fixtures {
    let source = format!(
      "{}{values}\n",
      fixture["source"].as_str().unwrap_or_default()
    );
    let expected = fixture.get("rust").unwrap_or(&fixture["hashes"]);
    let expected: Vec<Option<String>> =
      serde_json::from_value(expected.clone()).unwrap_or_default();
    let hashes = checked_hashes(transform_program(parse_js(&source)));
    assert_eq!(hashes, expected, "{}", fixture["name"]);
  }
}

/// Writes each sample's hashes and output to `<path>.out.json`; run by the compiler's randomized parity test.
#[test]
#[ignore = "run with GT_TAGGED_TEMPLATE_SAMPLES=<sources.json>"]
fn tagged_template_hash_samples() {
  let path = std::env::var("GT_TAGGED_TEMPLATE_SAMPLES").unwrap_or_default();
  let sources: Vec<String> =
    serde_json::from_str(&std::fs::read_to_string(&path).unwrap_or_default()).unwrap_or_default();
  assert!(!sources.is_empty(), "no samples in {path:?}");
  let results: Vec<serde_json::Value> = sources
    .iter()
    .map(
      |source| match std::panic::catch_unwind(|| try_parse_js(source)) {
        Err(_) => serde_json::json!({ "error": "the parser panicked" }),
        Ok(Err(error)) => serde_json::json!({ "error": error }),
        Ok(Ok(program)) => {
          let (before, after) = transform_program(program);
          let output = code(&after);
          let hashes = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            checked_hashes((before, after))
          }));
          match hashes {
            Ok(hashes) => serde_json::json!({ "hashes": hashes, "code": output }),
            Err(_) => serde_json::json!({ "error": "a template or unhashed tag changed" }),
          }
        }
      },
    )
    .collect();
  std::fs::write(
    format!("{path}.out.json"),
    serde_json::to_string(&results).unwrap_or_default(),
  )
  .unwrap_or_else(|error| panic!("{error}"));
}

/// A local `GT` above `import * as GT` is not gt-next's namespace, while the `t` of `useGT` still hashes.
#[test]
fn hashes_a_template_beside_a_local_gt_that_shadows_the_namespace_import() {
  use crate::ast::StringCollector;
  use crate::logging::LogLevel;
  use crate::visitor::TransformVisitor;
  use swc_core::ecma::visit::FoldWith;

  let source = r#"export function Greeting({ label }) {
  const GT = registry.getComponents();
  const t = useGT();
  return <GT.T>{t`Hello`}{label}</GT.T>;
}
import * as GT from 'gt-next';
import { useGT } from 'gt-next';
"#;
  let (_, program) = transform(source);
  let visitor = || {
    let mut visitor = TransformVisitor::new(
      LogLevel::Silent,
      true,
      None,
      false,
      false,
      StringCollector::new(),
    );
    visitor.settings.split_translations = true;
    visitor
  };
  let program = GLOBALS.set(&Globals::new(), || {
    let mut program = program;
    let mut observer = visitor();
    program.visit_mut_with(&mut observer);
    assert_eq!(observer.statistics.dynamic_content_violations, 0);
    program.fold_with(&mut visitor())
  });
  assert_eq!(
    templates(&program)
      .into_iter()
      .map(|(hash, ..)| hash)
      .collect::<Vec<_>>(),
    [Some("3621e454d7345edc".to_string())]
  );
  assert!(!code(&program).contains("_hash="), "{}", code(&program));
}
