//! Resolved SWC output against the compiler and the persisted hashes from generaltranslation/id.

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
    let config = crate::config::PluginConfig {
      compile_time_hash: true,
      disable_build_checks: true,
      mark_translation_tags,
      ..Default::default()
    };
    crate::transform(program, config, None, unresolved)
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
    <T context={derive(value)}>Save</T>;
    msg`Hi ${derive(name)}`;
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
    "const v=wrap(); function wrap(){return derive(value)} t`Hi ${{v}}`;",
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

#[test]
fn resolves_same_file_hooks_and_direct_receivers() {
  let source = r#"import * as GT from 'gt-next';
    const {useGT: useText} = GT;
    const useLabel = () => useText();
    const t = useLabel();
    t`Save`; GT.useGT()`Save`; useText()({context:'button'})`Save`;"#;
  let expected = r#"import * as GT from 'gt-next';
    const {useGT: useText} = GT;
    const useLabel = () => useText();
    const t = useLabel();
    t({$_hash:"ab72d114d0d156a9",$_t:1})`Save`;
    GT.useGT()({$_hash:"ab72d114d0d156a9",$_t:1})`Save`;
    useText()({context:'button',$_hash:"3638c6269a914b05",$_t:1})`Save`;"#;
  assert_eq!(to_code(&transform(source, true)), to_code(&parse(expected)));
  let direct = "import {useGT} from 'gt-next'; useGT()`Save`;";
  assert_eq!(
    to_code(&transform(direct, false)),
    to_code(&parse(
      r#"import {useGT} from 'gt-next'; useGT()({$_hash:"ab72d114d0d156a9"})`Save`;"#
    ))
  );
}

#[test]
fn manifest_records_deferred_messages_without_marking_them_as_translations() {
  let imports =
    "import {msg as label} from 'gt-next'; import * as GT from 'gt-next'; const local = label;";
  let source = format!(
    "{imports} label`Save`; GT.msg({{context:'button'}})`Save`; local`Hello, ${{{{name}}}}`;"
  );
  let expected = format!(
    r#"{imports}
    label({{$_hash:"ab72d114d0d156a9"}})`Save`;
    GT.msg({{context:'button',$_hash:"3638c6269a914b05"}})`Save`;
    local({{$_hash:"fbe7e3be237e663c"}})`Hello, ${{{{name}}}}`;"#
  );
  assert_eq!(
    to_code(&transform(&source, false)),
    to_code(&parse(&source))
  );
  let output = to_code(&transform(&source, true));
  assert_eq!(output, to_code(&parse(&expected)));
  assert_eq!(to_code(&transform(&output, true)), output);
}

#[test]
fn leaves_unknown_and_dynamic_receivers_untouched() {
  assert_unchanged(
    r#"import * as GT from 'gt-next'; import {msg, derive as d, useMessages} from 'gt-next';
    import {msg as foreign} from './labels';
    const m = useMessages();
    msg(dynamic); m('Save'); foreign`Save`;
    msg`Hi ${{name:d(value)}}`; GT.msg({context:GT.derive(value)})`Save`;
    msg`Hi ${value}`; msg({...options})`Save`;
    let mutable = GT.useGT; mutable = other; const t = mutable(); t`Save`;
    const useMixed = () => flag ? GT.useGT() : other(); useMixed()`Save`;
    function shadow(GT,msg) { const t = GT.useGT(); t`Save`; msg`Save`; }
    function render(t){return t`Save`} render(GT.useGT()); render(other);
  "#,
  );
}

#[test]
fn persists_the_same_jsx_keys_across_syntax_and_factory_calls() {
  // Expected keys are hashSource({dataFormat:'JSX', source, ...options}) from generaltranslation/id.
  let imports = r#"import {T as Text} from 'gt-next'; import * as GT from 'gt-next';
    import React, {createElement as make} from 'react'; import {jsx as render} from 'react/jsx-runtime';
    const Alias = Text; const {T: Label} = GT;"#;
  for (source, expected) in [
    (
      "<Alias>Save</Alias>",
      r#"<Alias _hash="9eb2dbf6073def42">Save</Alias>"#,
    ),
    (
      "<Label children='Cancel'/>",
      r#"<Label children='Cancel' _hash="d15d4ce9981708e9"/>"#,
    ),
    (
      "<GT.T children={'Save'}/>",
      r#"<GT.T children={'Save'} _hash="9eb2dbf6073def42"/>"#,
    ),
    (
      "<Text context='button' maxChars={5} requiresReview>Save</Text>",
      r#"<Text context='button' maxChars={5} requiresReview _hash="2c4a4c188842044b">Save</Text>"#,
    ),
    (
      "React.createElement(Label,null,'Save')",
      r#"React.createElement(Label,{_hash:"9eb2dbf6073def42"},'Save')"#,
    ),
    (
      "make(Text,{context:'button'},'Save')",
      r#"make(Text,{context:'button',_hash:"52c0e59b449da5ec"},'Save')"#,
    ),
    (
      "render(GT.T,{children:'Save'},key)",
      r#"render(GT.T,{children:'Save',_hash:"9eb2dbf6073def42"},key)"#,
    ),
  ] {
    let input = format!("{imports} {source};");
    let output = to_code(&transform(&input, false));
    assert_eq!(
      output,
      to_code(&parse(&format!("{imports} {expected};"))),
      "{source}"
    );
    assert_eq!(to_code(&transform(&output, true)), output);
  }
}

#[test]
fn leaves_ambiguous_components_and_props_untouched() {
  assert_unchanged(
    r#"import {T, Derive as D, derive as d} from 'gt-next';
    import * as GT from 'gt-next'; import React, {createElement} from 'react';
    import {T as Foreign} from './ui'; import {jsx} from './runtime';
    let Label = T; Label = Foreign; const Mixed = flag ? T : Foreign;
    const Alias = T; <Alias>{value}</Alias>; <Alias><Unknown>{value}</Unknown></Alias>;
    <Label>Save</Label>; <Foreign>Save</Foreign>; <Mixed>Save</Mixed>;
    function shadow(T,GT,createElement){ <T>Save</T>; <GT.T>Save</GT.T>; createElement(T,null,'Save'); }
    React.createElement = other; React.createElement(T,null,'Save');
    jsx(T,{children:'Save'}); createElement(Foreign,null,'Save');
    createElement(T,{...props},'Save'); createElement(T,props,'Save');
    createElement(T,null,'Save',more); createElement(T,null,d(input));
    createElement(T,{context:d(input)},'Save'); createElement(T,{_hash:'supplied'},'Save');
    <T><span {...props}/></T>; <T><GT.Var {...props}>{x}</GT.Var></T>;
    <T/>; <T {...props}>Save</T>; <T children={value}/>; <T children="One">Two</T>;
    <T maxChars={limit}>Save</T>; <T context={GT.derive(x)}>Save</T>;
    <T context={d(x)}>Save</T>; <T>Hi <D>{name}</D></T>; <T>Hi {name}</T>;
    <T><GT.Var>{d(x)}</GT.Var></T>; <T><span title={GT.derive(x)}>Save</span></T>;
    <T>{d(x)}</T>; <T _hash="supplied">Save</T>;
  "#,
  );
}

#[test]
fn keeps_explicit_children_after_a_descendant_spread() {
  let direct = "import {T} from 'gt-next'; <T><Button>Save</Button></T>;";
  let spread = direct.replace("<Button>", "<Button {...props}>");
  let output = to_code(&transform(direct, false));
  assert!(output.contains("_hash="));
  assert_eq!(
    to_code(&transform(&spread, false)),
    output.replace("<Button>", "<Button {...props}>")
  );
}

#[test]
fn quoted_message_options_match_the_runtime_without_overwriting_hashes() {
  let src = r#"import {useGT,msg} from 'gt-next'; const t=useGT();
    t({context:'button'})`Save`; msg({'context':'button'})`Save`;
    t({"context":"button",'maxChars':5,requiresReview:true})`Save`;
    msg({context:'button',"maxChars":5,'requiresReview':true})`Save`;"#;
  let button = Some("3638c6269a914b05");
  let reviewed = Some("67d502711af7155e");
  check(src, &[button, button, reviewed, reviewed]);
  let output = to_code(&transform(src, true));
  assert_eq!(output.matches("$_t:").count(), 2);
  assert_eq!(to_code(&transform(&output, true)), output);
  assert_unchanged(
    r#"import {msg} from 'gt-next';
    msg({'context':label})`Save`; msg({['context']:'button'})`Save`;
    msg({'context':'button',...props})`Save`; msg({'$_hash':'manual'})`Save`;
    msg({'locale':'fr'})`Save`; msg({'maxChars':size})`Save`;"#,
  );
}

#[test]
fn resolves_message_helpers_and_parts_by_binding() {
  let src = r#"import * as GT from 'gt-next'; import {num as number} from 'gt-next';
    const ns=GT, fmt=ns.num, {num:format}=ns;
    GT.msg`Total: ${GT.num({amount})}`;
    GT.msg`Total: ${number({amount})}`;
    GT.msg`Total: ${fmt({amount})}`;
    GT.msg`Total: ${format({amount})}`;
    GT.msg`${ns.plural({count},{other:GT.part`${ns.n} ${GT.select({role},{other:'others'})}`})}`;
    GT.msg`${GT.ordinal({count},{other:ns.part`${GT.n} ${GT.date({when})} ${GT.time({when})}`})}`;"#;
  let total = Some("92bdbbbcf4706d17");
  check(
    src,
    &[
      total,
      total,
      total,
      total,
      Some("73b67eecd8d2765c"),
      None,
      Some("2d99859ef4f09120"),
      None,
    ],
  );
  assert!(!to_code(&transform(src, true)).contains("$_t"));
  assert_eq!(to_code(&transform(src, false)), to_code(&parse(src)));
}

#[test]
fn skips_unproven_helpers_and_derived_values() {
  let imports =
    "import * as GT from 'gt-next'; import {msg} from 'gt-next'; import * as other from './other';";
  for body in [
    "function f(GT){return msg`Total: ${GT.num({amount})}`}",
    "msg`Total: ${other.num({amount})}`;",
    "let fmt=GT.num; fmt=other.num; msg`Total: ${fmt({amount})}`;",
    "let ns=GT; ns=other; msg`Total: ${ns.num({amount})}`;",
    "GT.num=other.num; msg`Total: ${GT.num({amount})}`;",
    "const ns=GT; delete ns.num; msg`Total: ${GT.num({amount})}`;",
    "const ns=GT; GT.num=other.num; const fmt=ns.num; msg`Total: ${fmt({amount})}`;",
    "msg`Total: ${GT.num({amount:GT.derive(value)})}`;",
    "const ns=GT; const d=ns.derive; msg`${ns.date({when},{timeZone:d(value)})}`;",
    "msg`${GT.plural({count},{other:GT.part`${GT.num({amount:GT.derive(x)})}`})}`;",
    "msg`${GT.n}`;",
  ] {
    assert_unchanged(&format!("{imports} {body}"));
  }
}

#[test]
fn unrelated_react_reads_do_not_hide_create_element() {
  for import in [
    "import React from 'react';",
    "import * as React from 'react';",
  ] {
    let src = format!("{import} import {{T}} from 'gt-next'; React.useState(1); const v=React.version; React['useMemo'](fn,[]); React.createElement(T,null,'Save');");
    let expected = src.replace("null", r#"{_hash:"9eb2dbf6073def42"}"#);
    for flag in [false, true] {
      assert_eq!(to_code(&transform(&src, flag)), to_code(&parse(&expected)));
    }
  }
}

#[test]
fn skips_mutated_and_unrelated_factories() {
  for change in [
    "React=other;",
    "React.createElement=other;",
    "delete React.createElement;",
    "React[key]=other;",
    "Object.assign(React, replacements);",
    "const alias=React; alias.createElement=other;",
  ] {
    assert_unchanged(&format!("import React from 'react'; import {{T}} from 'gt-next'; {change} React.createElement(T,null,'Save');"));
  }
  assert_unchanged("import React from 'react'; import {T} from 'gt-next'; function f(React){return React.createElement(T,null,'Save')} other.createElement(T,null,'Save');");
}

#[test]
fn clones_use_their_own_children_and_preserve_the_original() {
  let imports = r#"import {T} from 'gt-next';
    import React, {cloneElement as clone, createElement as make} from 'react';"#;
  let cases = [
    (
      "clone(make(T,null,'Save'),null,'Cancel')",
      r#"clone(make(T,{_hash:"9eb2dbf6073def42"},'Save'),
          {_hash:"d15d4ce9981708e9"},'Cancel')"#,
    ),
    (
      "const el=React.createElement(T,null,'Save'); const copy=el;
       React.cloneElement(copy,{children:'Cancel'})",
      r#"const el=React.createElement(T,{_hash:"9eb2dbf6073def42"},'Save'); const copy=el;
         React.cloneElement(copy,{children:'Cancel',_hash:"d15d4ce9981708e9"})"#,
    ),
    (
      "clone(make(T,{context:'button'},'Cancel'),null,'Save')",
      r#"clone(make(T,{context:'button',_hash:"09adc067dc2bfd01"},'Cancel'),
          {_hash:"52c0e59b449da5ec"},'Save')"#,
    ),
    (
      "function show(){return clone(el,null,'Cancel')} const el=make(T,null,'Save')",
      r#"function show(){return clone(el,{_hash:"d15d4ce9981708e9"},'Cancel')}
         const el=make(T,{_hash:"9eb2dbf6073def42"},'Save')"#,
    ),
    (
      "make(T,null,'Save')",
      r#"make(T,{_hash:"9eb2dbf6073def42"},'Save')"#,
    ),
  ];
  for (src, expected) in cases {
    let input = format!("{imports} {src};");
    for flag in [true, false] {
      let output = to_code(&transform(&input, flag));
      assert_eq!(output, to_code(&parse(&format!("{imports} {expected};"))));
      assert_eq!(to_code(&transform(&output, flag)), output);
    }
  }
}

#[test]
fn leaves_unproven_clones_and_manual_hashes_to_the_runtime() {
  let imports = "import {T} from 'gt-next'; import {cloneElement,createElement} from 'react';";
  for src in [
    "cloneElement(createElement(T,null,'Save'), props)",
    "cloneElement(cloneElement(createElement(T,null,'Save'),null,'Cancel'),null,label)",
    "cloneElement(createElement(T,{_hash:'manual'},'Save'),null,'Cancel')",
    "cloneElement(createElement(T,null,'Save'),{_hash:'manual'},'Cancel')",
    "cloneElement(createElement(T,null,'Save'),{...props})",
    "cloneElement(createElement(T,null,'Save'),{context:ctx})",
    "cloneElement(<T>Save</T>,{children:value})",
    "let el=createElement(T,null,'Save'); cloneElement(el,null,'Cancel')",
    "let el; el=createElement(T,null,'Save'); cloneElement(el,null,'Cancel')",
    "let el=createElement(T,null,'Save'); const alias=el; cloneElement(alias,null,'Cancel')",
  ] {
    let input = format!("{imports} {src};");
    for flag in [true, false] {
      assert_eq!(to_code(&transform(&input, flag)), to_code(&parse(&input)));
    }
  }
}

#[test]
fn hashes_placeholder_types_and_static_names_inside_branches() {
  let imports =
    r#"import {T,Plural,Num,Var,Num as Price} from 'gt-next'; import * as GT from 'gt-next';"#;
  for (content, hash) in [
    (
      "<Plural n={n} one={<Num>{n}</Num>}>items</Plural>",
      "899c4d0d94163947",
    ),
    (
      "<Plural n={n} one={<Price>{1}</Price>}>items</Plural>",
      "899c4d0d94163947",
    ),
    (
      "<Plural n={n} one={<><GT.Num children={n}/></>}>items</Plural>",
      "a1200263ac127b81",
    ),
    ("<Var children={value}/>", "92a109e51e23881d"),
    ("<Num name={'amount'}>{value}</Num>", "81ebe3007f2abcce"),
  ] {
    let src = format!("{imports} <T>{content}</T>;");
    let expected = src.replace("<T>", &format!(r#"<T _hash="{hash}">"#));
    for flag in [false, true] {
      assert_eq!(
        to_code(&transform(&src, flag)),
        to_code(&parse(&expected)),
        "{content}"
      );
    }
  }
}

#[test]
fn rejects_unproven_placeholders_dynamic_names_and_derive() {
  for content in [
    "<Num name={key}>{n}</Num>",
    "<Var><Derive>{name}</Derive></Var>",
    "<Num name='first' name='last'>{n}</Num>",
    "<Plural n={n} one={<Num {...props}>{n}</Num>}>items</Plural>",
    "<Plural n={n} one={<><Num>{n}</Num>{value}</>}>items</Plural>",
    "<Plural n={n} one={<span>{n}</span>}>items</Plural>",
    "<Plural n={n} one={<Num>{getValue()}</Num>}>items</Plural>",
    "<Plural n={n} one={<Var children={derive(n)}/>}>items</Plural>",
    "<Plural n={n} one={<Derive>{n}</Derive>}>items</Plural>",
  ] {
    assert_unchanged(&format!("import {{T,Num,Plural,Var,Derive,derive}} from 'gt-next'; const getValue=()=>derive(n); <T>{content}</T>;"));
  }
  assert_unchanged("import {T,Num,Plural} from 'gt-next'; function f(Num){return <T><Plural n={n} one={<Num>{n}</Num>}>items</Plural></T>}");
}

#[test]
fn literal_messages_are_deferred_and_only_marked_for_manifests() {
  let src = r#"import {msg} from 'gt-next'; import * as GT from 'gt-next';
    const {'msg': label}=GT;
    msg('Save'); GT['msg']("Save"); label(`Save`);"#;
  assert_eq!(to_code(&transform(src, false)), to_code(&parse(src)));
  check(src, &[SAVE, SAVE, SAVE]);
  let out = to_code(&transform(src, true));
  assert!(!out.contains("$_t"));
  assert_eq!(to_code(&transform(&out, true)), out);
  let escaped = r#"import {msg} from 'gt-next'; msg('${a}`\n\\');"#;
  let rewritten = to_code(&transform(escaped, true));
  check(&rewritten, &[Some("5739d0b11f841bbd")]);
  assert_unchanged(
    r#"import {msg,derive,useMessages} from 'gt-next';
    const m=useMessages(); m('Save'); msg(dynamic); msg(...args); msg('Save', other);
    msg(derive('Save')); function f(msg){return msg('Save')}"#,
  );
}

#[test]
fn follows_static_hook_bindings_only() {
  check(
    r#"import * as GT from 'gt-next'; function useLabel(){return GT.useGT()}
    const t=useLabel(); t`Save`; GT['useGT']()`Save`;"#,
    &[SAVE, SAVE],
  );
  assert_unchanged(
    r#"import {useGT} from 'gt-next'; function useLabel(){return useGT()}
    useLabel=foreign; const t=useLabel(); t`Save`;"#,
  );
}

#[test]
fn clones_inherit_text_and_static_options() {
  let imports =
    "import {T} from 'gt-next'; import {createElement as make,cloneElement as clone} from 'react';";
  for element in [
    "<T>Save</T>",
    "<T children='Save'/>",
    "<T>{'Save'}</T>",
    "make(T,null,'Save')",
  ] {
    for flag in [true, false] {
      let src = format!(
        "{imports} const el={element}; clone(el,{{key:'row'}});
         clone(el,{{context:'button'}}); clone(el);"
      );
      let out = to_code(&transform(&src, flag));
      assert!(out.contains("9eb2dbf6073def42"), "{out}");
      assert_eq!(out.matches("52c0e59b449da5ec").count(), 1, "{out}");
      assert_eq!(to_code(&transform(&out, flag)), out);
    }
  }
}

#[test]
fn dynamic_clone_children_leave_the_original_reader_visible() {
  let imports = "import {T} from 'gt-next'; import {cloneElement,createElement} from 'react';";
  for (input, output) in [
    (
      "cloneElement(el,null,label)",
      "cloneElement(el,{_hash:void 0},label)",
    ),
    (
      "cloneElement(el,{children:value})",
      "cloneElement(el,{children:value,_hash:void 0})",
    ),
  ] {
    let src = format!("{imports} const el=createElement(T,null,'Save'); [el,{input}];");
    let expected = format!(
      r#"{imports} const el=createElement(T,{{_hash:"9eb2dbf6073def42"}},'Save'); [el,{output}];"#
    );
    assert_eq!(to_code(&transform(&src, false)), to_code(&parse(&src)));
    let out = to_code(&transform(&src, true));
    assert_eq!(out, to_code(&parse(&expected)));
    assert_eq!(to_code(&transform(&out, true)), out);
  }
  assert_unchanged(&format!(
    "{imports} const el=createElement(T,null,'Save'); cloneElement(el,{{...props}});"
  ));
}

#[test]
fn follows_compiled_namespace_imports_without_trusting_mutable_objects() {
  let imports = r#"const ui=require("gt-next"), runtime=require("react/jsx-runtime");"#;
  let src = format!(
    "{imports} const t=(0,ui.useGT)(); t`Save`; (0,runtime.jsx)(ui.T,{{children:'Save'}});"
  );
  let output = to_code(&transform(&src, true));
  assert!(output.contains("9eb2dbf6073def42"), "{output}");
  assert!(output.contains("ab72d114d0d156a9"), "{output}");
  for setup in [
    "const ui=require('other');",
    "const require=other, ui=require('gt-next');",
    "const ui=require('gt-next');ui.useGT=foreign;",
    "const ui=require('gt-next');require('gt-next').useGT=foreign;",
    "const ui=require('gt-next');delete ui.useGT;",
    "const ui=require('gt-next');Object.assign(ui,other);",
    "const ui=require('gt-next');const alias=ui;alias.useGT=other;",
    "let ui=require('gt-next');ui=other;",
  ] {
    assert_unchanged(&format!("{setup} const t=(0,ui.useGT)(); t`Save`;"));
  }
  assert_unchanged(&format!(
    "{imports} const t=(0,ui.useGT)(); t`Hi ${{{{name:(0,ui.derive)(x)}}}}`;"
  ));
}

#[test]
fn unproven_cross_file_receivers_and_runtime_lookups_are_not_declarations() {
  assert_unchanged(
    r#"import {useMessages, useGT, derive} from 'gt-next';
    import {T, useGT as useLabels} from './barrel';
    export function Render({t, deferred, parts, state}) {
      const label=useLabels(), local=useGT(), m=useMessages();
      const value=()=>derive(state);
      return [<T>Save</T>, label`Save`, t`Save`, m(deferred), m(parts.join(' ')),
        local`Ticket ${value()}`];
    }"#,
  );
}
