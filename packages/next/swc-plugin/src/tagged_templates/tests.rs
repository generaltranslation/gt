//! Expected hashes come from the compiler's injectTaggedTemplateHash (Babel) on the same sources.

use super::inject;
use swc_core::common::{sync::Lrc, FileName, Globals, Mark, SourceMap, GLOBALS};
use swc_core::ecma::ast::*;
use swc_core::ecma::codegen::to_code;
use swc_core::ecma::parser::{Parser, StringInput, Syntax, TsSyntax};
use swc_core::ecma::transforms::base::resolver;
use swc_core::ecma::visit::{Visit, VisitMutWith, VisitWith};

fn parse(source: &str) -> Program {
  let syntax = Syntax::Typescript(TsSyntax {
    tsx: true,
    ..Default::default()
  });
  let cm: Lrc<SourceMap> = Default::default();
  let file = cm.new_source_file(FileName::Anon.into(), source.to_string());
  let mut parser = Parser::new(syntax, StringInput::from(&*file), None);
  let module = parser
    .parse_module()
    .unwrap_or_else(|error| panic!("{error:?}"));
  assert!(parser.take_errors().is_empty(), "{source}");
  Program::Module(module)
}

fn transform(source: &str, mark_translation_tags: bool) -> Program {
  GLOBALS.set(&Globals::new(), || {
    let mut program = parse(source);
    let unresolved = Mark::new();
    program.visit_mut_with(&mut resolver(unresolved, Mark::new(), true));
    inject(&mut program, unresolved, mark_translation_tags);
    program
  })
}

#[derive(Default)]
struct Hashes(Vec<Option<String>>);

impl Visit for Hashes {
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
    self.0.push(hash);
    template.visit_children_with(self);
  }
}

fn check(source: &str, expected: &[Option<&str>]) {
  let mut hashes = Hashes::default();
  transform(source, true).visit_with(&mut hashes);
  let values: Vec<_> = hashes.0.iter().map(Option::as_deref).collect();
  assert_eq!(values, expected, "{source}");
}

fn assert_unchanged(source: &str) {
  assert_eq!(
    to_code(&transform(source, true)),
    to_code(&parse(source)),
    "{source}"
  );
}

#[test]
fn wraps_a_bare_tag_with_only_the_hash_by_default() {
  let source = "import {useGT} from 'gt-next'; const t = useGT(); t`Hello, world!`;";
  let expected = r#"import {useGT} from 'gt-next'; const t = useGT();
    t({$_hash: "ff19a862f1879cc3"})`Hello, world!`;"#;
  let config: crate::config::PluginConfig =
    serde_json::from_str(r#"{"compileTimeHash":true}"#).unwrap_or_default();
  assert!(config.compile_time_hash);
  assert_eq!(
    to_code(&transform(source, config.mark_translation_tags)),
    to_code(&parse(expected))
  );
}

#[test]
fn appends_the_hash_as_the_last_option() {
  let source = "import {useGT} from 'gt-next'; const t = useGT(); t({context:'button'})`Save`;";
  let expected = r#"import {useGT} from 'gt-next'; const t = useGT();
    t({context:'button', $_hash: "3638c6269a914b05"})`Save`;"#;
  assert_eq!(
    to_code(&transform(source, false)),
    to_code(&parse(expected))
  );
}

#[test]
fn marks_new_use_gt_hashes_once_when_enabled() {
  let source =
    "import {useGT} from 'gt-next'; const t = useGT(); t`Save`; t({context:'button'})`Save`;";
  let expected = r#"import {useGT} from 'gt-next'; const t = useGT();
    t({$_hash: "ab72d114d0d156a9", $_t: 1})`Save`;
    t({context:'button', $_hash: "3638c6269a914b05", $_t: 1})`Save`;"#;
  let output = to_code(&transform(source, true));
  assert_eq!(output, to_code(&parse(expected)));
  assert_eq!(to_code(&transform(&output, true)), output);
}

/// The shared wire-format fixtures, as the compiler's fixture parity test runs them.
#[test]
fn wire_format_fixtures() {
  let fixtures: Vec<serde_json::Value> = serde_json::from_str(include_str!(
    "../../../../../test-fixtures/message-tree-wire-format.json"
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
    let mut hashes = Hashes::default();
    transform(&source, true).visit_with(&mut hashes);
    let expected = if template.contains("derive(") {
      None
    } else {
      fixture["hash"].as_str()
    };
    assert_eq!(hashes.0[0].as_deref(), expected, "{}", fixture["name"]);
    assert!(hashes.0.iter().skip(1).all(Option::is_none));
  }
}

const SAVE: Option<&str> = Some("ab72d114d0d156a9");

#[test]
fn follows_helpers_aliases_and_jsx_inside_the_file() {
  check(
    r#"
    import { useGT as useLabels } from 'gt-next';
    function label(t) { return t`Save`; }
    const through = t => label(t);
    const Tile = ({label: t}) => t`Save`;
    function Button(props) { return props.t`Save`; }
    export function Main() {
      const t = useLabels();
      const tr = t;
      label(t);
      through(tr);
      return <section><Tile label={t}>caption</Tile><Button t={tr}/>{tr`Save`}</section>;
    }"#,
    &[SAVE, SAVE, SAVE, SAVE],
  );
}

#[test]
fn does_not_infer_an_escaping_or_mixed_receiver() {
  let cases = [
    "export function show(t){return t`Save`} show(t);",
    "function show(t){return t`Save`} export {show};show(t);",
    "function show(t){return t`Save`} useIt(show);show(t);",
    "function show(t){return t`Save`} show(t);show(raw);",
    "function show(t){return t`Save`} show(t);show();",
    "function show(t){return t`Save`} show(t);show(...args);",
    "function show(t){t=raw;return t`Save`} show(t);",
    "function show(t){return t`Save`} show(t({context:'a'}));",
    "function show(t){return t`Save`} otherFile(t);",
    "const Tile=({t})=>t`Save`; function render(){return <Tile t={t} {...props}/>}",
    "const Tile=({t})=>t`Save`; function render(){return cloneElement(<Tile t={t}/>, {t:raw})}",
    "const Tile=props=>{props.t=raw;return props.t`Save`}; function render(){return <Tile t={t}/>}",
    "const Tile=props=>{otherFile(props);return props.t`Save`}; function render(){return <Tile t={t}/>}",
    "function local(useGT){const t=useGT();return t`Save`}",
    "function local(t){return t`Save`} local(raw);",
  ];
  for body in cases {
    let source = format!("import {{useGT}} from 'gt-next'; const t = useGT(); {body}");
    assert_unchanged(&source);
  }
}

#[test]
fn preserves_unrelated_apis_and_non_static_templates() {
  let source = r#"
    import { useGT, msg, derive, T } from 'gt-next';
    import { getGT } from 'gt-next/server';
    import {useGT as useOther} from './library';
    const t = useGT();
    const foreign = useOther();
    const server = await getGT();
    const configured = t({context:'other'});
    <T>Save</T>;
    msg`Save`;
    foreign`Save`;
    server`Save`;
    configured`Save`;
    t({locale:'fr'})`Save`;
    t({$_hash:'existing'})`Save`;
    t({context:label})`Save`;
    t`Hi ${derive('Ada')}`;
    t`Hi ${props.name}`;
    t`Hi ${{name,other}}`;
    t`Hi ${{_gt_name}}`;
    { let t = useGT(); t=raw; t`Save` }
    "#;
  assert_unchanged(source);
}

#[test]
fn skips_mutated_or_unknown_variables() {
  for vars in [
    "let value='';value={name};",
    "let value='';({value}=obj);",
    "let value='';[value]=list;",
    "let value='';for(value of list){}",
    "let value='';function mutate(){value={name}}",
    "let v='';v={name};const value=v;",
    "let v='';v={name};const value=cond ? v : '';",
    "const value = getValue();",
    "const value = maybe || fallback;",
    "const value = { name };",
    "const {value} = props;",
    "const value = derive('test');",
    "const value = part`Hello`;",
    "const value = n;",
    "let value='';eval(code);",
  ] {
    let source = format!(
      "import {{useGT,derive,part,n}} from 'gt-next';const t=useGT();{vars}t`Hi ${{value}}!`;"
    );
    assert_unchanged(&source);
  }
}

#[test]
fn recognizes_fixed_local_values_and_type_assertions() {
  check(
    r#"import { useGT } from 'gt-next';
    const t = (useGT() as GT)!;
    const name = 'Ada';
    const a = name;
    const b = ok ? a : name;
    t`Hi ${b}!`;
    t`Hi ${{name}}!`;
    t`Hi ${{_gt_1: name}}!`;
    t`Save`;
    "#,
    &[
      Some("067ccea6cfb338fd"),
      Some("24fafab5be9ed33d"),
      None,
      SAVE,
    ],
  );
}

#[test]
fn skips_replaced_references_and_shadowed_imports() {
  for body in [
    "function f(t){[t]=xs;return t`Save`} f(t);",
    "function f(t){for(t of xs){}return t`Save`} f(t);",
    "function f(t){({t}=props);return t`Save`} f(t);",
    "function f(t){function change(){t=raw}return t`Save`} f(t);",
    "function f(t){return t`Save`} f(t);f=other;",
    "function f({t}){return t`Save`} f({t});f({t:raw});",
    "function Tile({t}){return t`Save`} function App(){return <><Tile t={t}/><Tile t={raw}/></>}",
    "function Tile({children:t}){return t`Save`} function App(){return <Tile children={t}>Other</Tile>}",
    "function Tile({t}){return t`Save`} function App(){return <Container><Tile t={t}/></Container>}",
  ] {
    let source = format!("import {{useGT}} from 'gt-next';const t=useGT();{body}");
    assert_unchanged(&source);
  }
}

#[test]
fn leaves_derived_inputs_to_the_runtime() {
  let source = r#"
    import {useGT, derive as dynamic, part, plural, time} from 'gt-next';
    import * as GT from 'gt-next';
    const t = useGT();
    const alias = dynamic;
    const value = alias(input);
    t`Hi ${{name: dynamic(input)}}`;
    t`Hi ${{name: alias(input)}}`;
    t`Hi ${{value}}`;
    t`Hi ${typeof dynamic(input)}`;
    t`Hi ${`user ${dynamic(input)}`}`;
    t`Hi ${{name: GT.derive(input)}}`;
    t`Hi ${{name: GT['derive'](input)}}`;
    t`${plural({count}, { one: part`${dynamic(input)}`, other: 'many' })}`;
    t`${time({start}, {timeZone: dynamic(input)})}`;
    t({context:dynamic(input)})`Save`;
  "#;
  assert_unchanged(source);
}

#[test]
fn follows_derive_through_local_inputs() {
  for body in [
    "const ns = GT; const {derive: d}=ns; t`Hi ${{name: d(value)}}`;",
    "const {derive: d} = require('gt-next'); t`Hi ${{name: d(value)}}`;",
    "const api = {d: derive}; const {d}=api; t`Hi ${{name:d(value)}}`;",
    "function label(x){return helper(x)} const helper = x=>derive(x); t`Hi ${{name:label(value)}}`;",
    "let x; x = derive(value); t`Hi ${{x}}`;",
    "const label = x => derive(x); t`Hi ${{name:label(value)}}`;",
    "function label(x){return derive(x)} t`Hi ${{name:label(value)}}`;",
    "function show(x){return t`Hi ${{x}}`} show(derive(value));",
    "function show(d){return t`Hi ${{name:d(value)}}`} const next=f=>show(f); next(derive);",
    "function Label({d}){return t`Hi ${{name:d(value)}}`} function App(){return <Label d={derive}/>}",
  ] {
    let source = format!("import {{useGT, derive}} from 'gt-next'; import * as GT from 'gt-next'; const t=useGT();{body}");
    assert_unchanged(&source);
  }
  let source = "import {useGT} from 'gt-next'; const t=useGT(); t`Hi ${{name: require('gt-next').derive(value)}}`;";
  assert_unchanged(source);
}

#[test]
fn preserves_static_neighbors_and_unrelated_bindings() {
  check(
    r#"import {useGT, derive} from 'gt-next';
    const t=useGT();
    t`Save`;
    t`Hi ${{name:derive(x)}}!`;
    function other(derive){return t`Hi ${{name:derive(x)}}!`}
    const api={derive: x=>x};
    t`Hi ${{name:api.derive(x)}}!`;
    t`Save`;
 "#,
    &[
      SAVE,
      None,
      Some("24fafab5be9ed33d"),
      Some("24fafab5be9ed33d"),
      SAVE,
    ],
  );
}
