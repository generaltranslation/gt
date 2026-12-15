use super::*;
use swc_core::{
  common::{sync::Lrc, FileName, Globals, Mark, SourceMap, GLOBALS},
  ecma::{
    codegen::to_code,
    parser::{Parser, StringInput, Syntax, TsSyntax},
    transforms::base::resolver,
    visit::VisitMutWith,
  },
};

fn paths() -> SegmentPaths {
  SegmentPaths {
    project_dir: "/repo/apps/shop".into(),
    project_prefix: "apps/shop".into(),
    app_dir: "app".into(),
    page_extensions: None,
  }
}

#[test]
fn strips_only_the_known_project_prefix_and_extension() {
  let mut paths = paths();
  for (file, expected) in [
    ("apps/shop/app/layout.tsx", "app/layout"),
    ("/repo/apps/shop/app/page.js", "app/page"),
    (
      "apps/shop/app/(shop)/@modal/(..)photo/[id]/page.jsx",
      "app/(shop)/@modal/(..)photo/[id]/page",
    ),
    (
      "apps/shop/app/(group)/[...rest]/layout.tsx",
      "app/(group)/[...rest]/layout",
    ),
    ("apps/shop/app/[[...rest]]/page.ts", "app/[[...rest]]/page"),
  ] {
    assert_eq!(paths.id(file).as_deref(), Some(expected));
  }
  paths.app_dir = "src/app".into();
  paths.project_dir = "D:/repo/apps/shop".into();
  assert_eq!(
    paths
      .id(r"D:\repo\apps\shop\src\app\[id]\layout.tsx")
      .as_deref(),
    Some("src/app/[id]/layout")
  );
  paths.project_prefix.clear();
  assert_eq!(
    paths.id("./src/app/page.tsx").as_deref(),
    Some("src/app/page")
  );
}

#[test]
fn ignores_unrelated_files_and_invalid_paths() {
  let mut paths = paths();
  for file in [
    "app/page.tsx",
    "apps/shopper/app/page.tsx",
    "apps/shop/src/app/page.tsx",
    "apps/shop/packages/other/app/page.tsx",
    "apps/shop/app/_private/page.tsx",
    "apps/shop/app/node_modules/foo/page.tsx",
    "apps/shop/app/../app/page.tsx",
    "apps/shop/app/./page.tsx",
    "apps/shop/app//page.tsx",
    "apps/shop/app/page.test.tsx",
    "apps/shop/app/page.tsx?client",
    "apps/shop/app/loading.tsx",
    "apps/shop/pages/page.tsx",
    "/repo/apps/other/app/page.tsx",
    "/repo/apps/shop/app/layout.md",
  ] {
    assert_eq!(paths.id(file), None, "{file}");
  }
  paths.page_extensions = Some(vec!["js".into()]);
  assert_eq!(paths.id("apps/shop/app/page.tsx"), None);
}

fn check(source: &str, tag: Option<&str>) {
  GLOBALS.set(&Globals::new(), || {
    let cm: Lrc<SourceMap> = Default::default();
    let file = cm.new_source_file(FileName::Anon.into(), source.to_owned());
    let syntax = Syntax::Typescript(TsSyntax {
      tsx: true,
      ..Default::default()
    });
    let mut parser = Parser::new(syntax, StringInput::from(&*file), None);
    let mut program = Program::Module(
      parser
        .parse_module()
        .unwrap_or_else(|e| panic!("{source}: {e:?}")),
    );
    assert!(parser.take_errors().is_empty(), "{source}");
    program.visit_mut_with(&mut resolver(Mark::new(), Mark::new(), true));
    let original = to_code(&program);
    let expected = match tag {
      Some(tag) => original.replacen(tag, &format!("{tag} {PROP}=\"app/cart/layout\""), 1),
      None => original.clone(),
    };
    if tag.is_some() {
      assert_ne!(original, expected);
    }
    let config = PluginConfig {
      compile_time_hash: true,
      log_level: LogLevel::Silent,
      ..Default::default()
    };
    for _ in 0..2 {
      inject(
        &mut program,
        &paths(),
        "apps/shop/app/cart/layout.tsx",
        &config,
      );
      assert_eq!(to_code(&program), expected, "{source}");
    }
  });
}

#[test]
fn adds_only_the_id_once_to_the_returned_element() {
  check(
    "import {GTSegment as Boundary} from 'gt-next'; export default async function Layout({children}) { function inner(){return 1} const fn = () => {return inner()}; return (<Boundary key={fn()}>{children}</Boundary>); }",
    Some("<Boundary key={fn()}"),
  );
  check(
    "import * as GT from 'gt-next'; export default () => <GT.GTSegment><p>Hello</p></GT.GTSegment>",
    Some("<GT.GTSegment"),
  );
  check("import {GTSegment} from 'gt-next'; export default function Page(){return <GTSegment>ok</GTSegment>}", Some("<GTSegment"));
  for body in [
    "const Page = async () => (<S>ok</S>); export default Page",
    "export default Page; function Page(){ return <S>ok</S> }",
    "const Page = function(){ return <S>ok</S> }; export { Page as default }",
    "export default function(){ return <S>ok</S> }",
    "export default () => {return <S>ok</S>}",
  ] {
    check(
      &format!("import {{GTSegment as S}} from 'gt-next'; {body}"),
      Some("<S"),
    );
  }
}

#[test]
fn requires_the_imported_value_binding() {
  for import in [
    "import { GTSegment } from 'gt-react'",
    "import { GTSegment } from './elsewhere'",
    "import { type GTSegment } from 'gt-next'",
    "import type { GTSegment } from 'gt-next'",
    "import GTSegment from 'gt-next'",
    "import { T as GTSegment } from 'gt-next'",
    "const GTSegment = fake",
  ] {
    check(
      &format!("{import}; export default () => <GTSegment/>"),
      None,
    );
  }
  check(
    "import { GTSegment as segment } from 'gt-next'; export default () => <segment/>",
    None,
  );
  check("import { GTSegment } from 'gt-next'; export default function Page(GTSegment){return <GTSegment/>}", None);
  check(
    "import * as GT from 'gt-next'; export default () => {const GT = fake; return <GT.GTSegment/>}",
    None,
  );
  check("'use strict'; 'use client'; import { GTSegment } from 'gt-next'; export default () => <GTSegment/>", None);
}

#[test]
fn skips_manual_ambiguous_and_partial_segments() {
  for body in [
    "export default () => <S _experimentalSegmentId='HOISTED'/>",
    "export default () => <S _experimentalSegmentId={id()}/>",
    "export default () => <S translations={{}}/>",
    "export default () => <S translations={undefined}/>",
    "export default () => <S _experimentalSegmentId='custom' translations={{}}/>",
    "export default () => <S translations={load()}/>",
    "export default () => <S {...props}/>",
    "export default () => <S><S/></S>",
    "export default () => <div><S/></div>",
    "export default () => <><S/><S/></>",
    "export default () => flag ? <S/> : null",
    "export default function Page(){if (flag) return null; return <S/>}",
    "export default function Page(){try {if (flag) return null} catch {} return <S/>}",
    "export default function Page(){const child = <S/>; return child}",
    "export default function Page(){return <S/>; return null}",
    "function Inner(){return <S/>} export default () => <Inner/>",
    "let Page = () => <S/>; export default Page",
    "function Page(){return <S/>} Page = other; export default Page",
    "export default function Page(){return <S/>} Page = other",
    "export default function* Page(){return <S/>}",
    "export const Page = () => <S/>; export {Page as default} from './other'",
  ] {
    check(
      &format!("import {{ GTSegment as S }} from 'gt-next'; {body}"),
      None,
    );
  }
}
