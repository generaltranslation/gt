use crate::ast::function_body;
use serde::Deserialize;
use std::collections::HashSet;
use swc_core::common::{SyntaxContext, DUMMY_SP};
use swc_core::ecma::visit::{Visit, VisitWith};
use swc_core::ecma::{ast::*, atoms::Atom};

mod explicit;

/// The `pageSegments` plugin option for server pages and non-root layouts.
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PageSegmentsConfig {
  /// Only mark a route segment the developer wrote. Omitted in automatic mode.
  #[serde(default)]
  pub explicit: bool,
  /// The Turbopack root gt-next pins, which Turbopack names files from.
  pub root: String,
  /// The App Router directory from the project directory: `app` or `src/app`.
  pub app_dir: String,
  /// The eligible page and layout files, from the project directory.
  pub pages: HashSet<String>,
  /// The `pageExtensions` of the Next.js config.
  pub page_extensions: Vec<String>,
  /// Starts the segment `id` the build step finds in compiled output.
  pub id_prefix: String,
}

pub const SEGMENT_SOURCE: &str = "gt-next/internal/_segment";
const SEGMENT_IMPORTED: &str = "PlacedTranslations";
const SEGMENT_LOCAL: &str = "GtNext_PlacedTranslations";
const PAGE_LOCAL: &str = "GtNext_Page";
const WRAPPER_NAME: &str = "GtNext_SegmentPage";
const PROPS_NAME: &str = "props";

/// The path of `filename` from the project directory `cwd`, with `/`
/// separators: Turbopack names files from `root`.
fn project_relative_path(filename: &str, root: &str, cwd: &str) -> Option<String> {
  let filename = filename.replace('\\', "/");
  let is_absolute = filename.starts_with('/') || filename.as_bytes().get(1) == Some(&b':');
  let path = if is_absolute {
    filename
  } else {
    format!(
      "{}/{filename}",
      root.replace('\\', "/").trim_end_matches('/')
    )
  };
  path
    .strip_prefix(cwd.replace('\\', "/").trim_end_matches('/'))?
    .strip_prefix('/')
    .map(str::to_string)
}

fn page_id_from_project(relative: &str, config: &PageSegmentsConfig) -> Option<String> {
  let in_app = relative
    .strip_prefix(config.app_dir.trim_matches('/'))?
    .strip_prefix('/')?;
  let (directory, basename) = in_app.rsplit_once('/').unwrap_or(("", in_app));
  // Next.js does not route private folders, so their files are ordinary modules.
  if directory.split('/').any(|segment| segment.starts_with('_')) {
    return None;
  }
  let (kind, extension) = ["page", "layout"].iter().find_map(|kind| {
    basename
      .strip_prefix(kind)?
      .strip_prefix('.')
      .map(|extension| (*kind, extension))
  })?;
  if !config
    .page_extensions
    .iter()
    .any(|page_extension| page_extension == extension)
  {
    return None;
  }
  Some(if directory.is_empty() {
    format!("app/{kind}")
  } else {
    format!("app/{directory}/{kind}")
  })
}

/// The id of a page or layout file of the App Router, as Turbopack names its
/// entry: `app/` and its path in the app directory, without the extension.
pub fn page_id(filename: &str, cwd: &str, config: &PageSegmentsConfig) -> Option<String> {
  let relative = project_relative_path(filename, &config.root, cwd)?;
  let id = page_id_from_project(&relative, config)?;
  config.pages.contains(&relative).then_some(id)
}

/// The file name as the plugin receives it, with `/` separators and without
/// its last extension, as Turbopack keys the page's entry: the build step
/// matches it to that key, whatever the id guessed.
fn page_file(filename: &str) -> String {
  let filename = filename.replace('\\', "/");
  let (directory, basename) = filename.rsplit_once('/').unwrap_or(("", &filename));
  let stem = basename.rsplit_once('.').map_or(basename, |(stem, _)| stem);
  if directory.is_empty() {
    stem.to_string()
  } else {
    format!("{directory}/{stem}")
  }
}

/// Percent-encodes every byte but `A-Z a-z 0-9 / _ . -`, so the id is valid
/// in a string literal of any quote style.
pub fn encode_page_id(id: &str) -> String {
  id.bytes()
    .map(|byte| {
      if byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'_' | b'.' | b'-') {
        (byte as char).to_string()
      } else {
        format!("%{byte:02X}")
      }
    })
    .collect()
}

fn has_directive(module: &Module) -> bool {
  module
    .body
    .iter()
    .map_while(|item| match item {
      ModuleItem::Stmt(Stmt::Expr(ExprStmt { expr, .. })) => match &**expr {
        Expr::Lit(Lit::Str(directive)) => Some(directive.value.to_string_lossy().into_owned()),
        _ => None,
      },
      _ => None,
    })
    .any(|directive| directive != "use strict")
}

/// Finds a `"use cache"` statement in any function: Next.js gives a cached
/// page or layout its props in its own way, which a wrapper would hide.
#[derive(Default)]
struct CacheDirectives {
  found: bool,
}

impl Visit for CacheDirectives {
  fn visit_expr_stmt(&mut self, statement: &ExprStmt) {
    if let Expr::Lit(Lit::Str(directive)) = &*statement.expr {
      self.found |= directive.value.to_string_lossy().starts_with("use cache");
    }
    statement.visit_children_with(self);
  }
}

fn has_cached_function(module: &Module) -> bool {
  let mut directives = CacheDirectives::default();
  module.visit_with(&mut directives);
  directives.found
}

const DYNAMIC: &str = "dynamic";

fn is_dynamic(name: &ModuleExportName) -> bool {
  match name {
    ModuleExportName::Ident(name) => &*name.sym == DYNAMIC,
    ModuleExportName::Str(name) => name.value == DYNAMIC,
  }
}

/// Whether the page can export a `dynamic` that makes it static: it would be
/// prerendered once, with a locale that need not be the request's, while the
/// root layout above it renders for each request. Only a `const` set to the
/// string literal `'auto'` or `'force-dynamic'` is known not to.
fn may_be_static(module: &Module) -> bool {
  module.body.iter().any(|item| match item {
    ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl { decl, .. })) => match decl {
      Decl::Var(var) => var.decls.iter().any(|declarator| match &declarator.name {
        Pat::Ident(name) => {
          &*name.id.sym == DYNAMIC
            && !(var.kind == VarDeclKind::Const
              && matches!(
                declarator.init.as_deref(),
                Some(Expr::Lit(Lit::Str(value))) if value.value == "auto" || value.value == "force-dynamic"
              ))
        }
        _ => true,
      }),
      Decl::Fn(FnDecl { ident, .. }) | Decl::Class(ClassDecl { ident, .. }) => {
        &*ident.sym == DYNAMIC
      }
      Decl::TsEnum(enum_decl) => &*enum_decl.id.sym == DYNAMIC,
      _ => false,
    },
    ModuleItem::ModuleDecl(ModuleDecl::ExportNamed(NamedExport { specifiers, .. })) => {
      specifiers.iter().any(|specifier| match specifier {
        ExportSpecifier::Named(ExportNamedSpecifier { orig, exported, .. }) => {
          is_dynamic(exported.as_ref().unwrap_or(orig))
        }
        ExportSpecifier::Namespace(ExportNamespaceSpecifier { name, .. }) => is_dynamic(name),
        ExportSpecifier::Default(_) => false,
      })
    }
    ModuleItem::ModuleDecl(ModuleDecl::ExportAll(_)) => true,
    _ => false,
  })
}

/// Whether `name` is a function declared in this module, or a `const` or
/// `let` set to an arrow or function expression.
fn declares_function(module: &Module, name: &Atom) -> bool {
  module.body.iter().any(|item| {
    let decl = match item {
      ModuleItem::Stmt(Stmt::Decl(decl)) => decl,
      ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl { decl, .. })) => decl,
      _ => return false,
    };
    match decl {
      Decl::Fn(function) => !function.declare && function.ident.sym == *name,
      Decl::Var(var) => {
        !var.declare
          && matches!(var.kind, VarDeclKind::Const | VarDeclKind::Let)
          && var.decls.iter().any(|declarator| {
            matches!(&declarator.name, Pat::Ident(binding) if binding.id.sym == *name)
              && matches!(
                declarator.init.as_deref(),
                Some(Expr::Arrow(_) | Expr::Fn(_))
              )
          })
      }
      _ => false,
    }
  })
}

/// Finds the binding `name` anywhere in what it visits.
struct Names<'a> {
  name: &'a Id,
  found: bool,
}

impl Visit for Names<'_> {
  fn visit_ident(&mut self, ident: &Ident) {
    self.found |= ident.to_id() == *self.name;
  }
}

fn names<'a>(node: &impl VisitWith<Names<'a>>, name: &'a Id) -> bool {
  let mut names = Names { name, found: false };
  node.visit_with(&mut names);
  names.found
}

/// Finds an assignment that may write `name`; a property write is not one.
struct Assigns<'a> {
  name: &'a Id,
  found: bool,
}

impl Visit for Assigns<'_> {
  fn visit_simple_assign_target(&mut self, target: &SimpleAssignTarget) {
    self.found |= !matches!(
      target,
      SimpleAssignTarget::Member(_)
        | SimpleAssignTarget::SuperProp(_)
        | SimpleAssignTarget::OptChain(_)
    ) && names(target, self.name);
    target.visit_children_with(self);
  }

  fn visit_assign_target_pat(&mut self, target: &AssignTargetPat) {
    self.found |= names(target, self.name);
    target.visit_children_with(self);
  }

  fn visit_for_head(&mut self, head: &ForHead) {
    self.found |= matches!(head, ForHead::Pat(pat) if names(&**pat, self.name));
    head.visit_children_with(self);
  }

  fn visit_update_expr(&mut self, update: &UpdateExpr) {
    self.found |= !matches!(&*update.arg, Expr::Member(_)) && names(&*update.arg, self.name);
    update.visit_children_with(self);
  }
}

/// Whether the module may assign `name`: an `export default function` binding
/// is live, so Next.js renders what it was last set to.
fn assigns(module: &Module, name: &Id) -> bool {
  let mut assigns = Assigns { name, found: false };
  module.visit_with(&mut assigns);
  assigns.found
}

fn ident(name: &str) -> Ident {
  Ident::new(Atom::new(name), DUMMY_SP, SyntaxContext::empty())
}

fn jsx_name(name: &str) -> JSXElementName {
  JSXElementName::Ident(ident(name))
}

fn page_binding(page: Box<Expr>) -> ModuleItem {
  ModuleItem::Stmt(Stmt::Decl(Decl::Var(Box::new(VarDecl {
    span: DUMMY_SP,
    ctxt: SyntaxContext::empty(),
    kind: VarDeclKind::Const,
    declare: false,
    decls: vec![VarDeclarator {
      span: DUMMY_SP,
      name: Pat::Ident(ident(PAGE_LOCAL).into()),
      init: Some(page),
      definite: false,
    }],
  }))))
}

fn segment_import() -> ModuleItem {
  ModuleItem::ModuleDecl(ModuleDecl::Import(ImportDecl {
    span: DUMMY_SP,
    specifiers: vec![ImportSpecifier::Named(ImportNamedSpecifier {
      span: DUMMY_SP,
      local: ident(SEGMENT_LOCAL),
      imported: Some(ModuleExportName::Ident(ident(SEGMENT_IMPORTED))),
      is_type_only: false,
    })],
    src: Box::new(SEGMENT_SOURCE.into()),
    type_only: false,
    with: None,
    phase: Default::default(),
  }))
}

fn segment_attr(name: &str, value: &str) -> JSXAttrOrSpread {
  JSXAttrOrSpread::JSXAttr(JSXAttr {
    span: DUMMY_SP,
    name: JSXAttrName::Ident(IdentName::new(name.into(), DUMMY_SP)),
    value: Some(JSXAttrValue::Str(value.into())),
  })
}

fn segment_page(id: &str, file: &str) -> ModuleItem {
  let page = JSXElement {
    span: DUMMY_SP,
    opening: JSXOpeningElement {
      span: DUMMY_SP,
      name: jsx_name(PAGE_LOCAL),
      attrs: vec![JSXAttrOrSpread::SpreadElement(SpreadElement {
        dot3_token: DUMMY_SP,
        expr: Box::new(Expr::Ident(ident(PROPS_NAME))),
      })],
      self_closing: true,
      type_args: None,
    },
    children: vec![],
    closing: None,
  };
  let segment = JSXElement {
    span: DUMMY_SP,
    opening: JSXOpeningElement {
      span: DUMMY_SP,
      name: jsx_name(SEGMENT_LOCAL),
      attrs: vec![segment_attr("id", id), segment_attr("file", file)],
      self_closing: false,
      type_args: None,
    },
    children: vec![JSXElementChild::JSXElement(Box::new(page))],
    closing: Some(JSXClosingElement {
      span: DUMMY_SP,
      name: jsx_name(SEGMENT_LOCAL),
    }),
  };
  let function = Function {
    params: vec![Param {
      span: DUMMY_SP,
      decorators: vec![],
      pat: Pat::Ident(ident(PROPS_NAME).into()),
    }],
    body: Some(function_body(vec![Stmt::Return(ReturnStmt {
      span: DUMMY_SP,
      arg: Some(Box::new(Expr::JSXElement(Box::new(segment)))),
    })])),
    ..Default::default()
  };
  ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
    span: DUMMY_SP,
    decl: DefaultDecl::Fn(FnExpr {
      ident: Some(ident(WRAPPER_NAME)),
      function: Box::new(function),
    }),
  }))
}

/// None for a default export that is not a function this module writes: the
/// plugin cannot tell what an imported or computed value is.
fn unexport_page(item: &ModuleItem, module: &Module) -> Option<Vec<ModuleItem>> {
  match item {
    ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
      decl: DefaultDecl::Fn(FnExpr {
        ident: Some(name),
        function,
      }),
      ..
    }))
      if !assigns(module, &name.to_id()) =>
    {
      Some(vec![
        ModuleItem::Stmt(Stmt::Decl(Decl::Fn(FnDecl {
          ident: name.clone(),
          declare: false,
          function: function.clone(),
        }))),
        page_binding(Box::new(Expr::Ident(name.clone()))),
      ])
    }
    ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
      decl: DefaultDecl::Fn(function @ FnExpr { ident: None, .. }),
      ..
    })) => Some(vec![page_binding(Box::new(Expr::Fn(function.clone())))]),
    ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultExpr(ExportDefaultExpr { expr, .. })) => {
      match &**expr {
        Expr::Arrow(_) | Expr::Fn(_) => Some(vec![page_binding(expr.clone())]),
        Expr::Ident(name) if declares_function(module, &name.sym) => {
          Some(vec![page_binding(expr.clone())])
        }
        _ => None,
      }
    }
    _ => None,
  }
}

/// Returns a build warning when a handwritten route must inherit its catalog.
pub fn transform(
  program: &mut Program,
  config: Option<&PageSegmentsConfig>,
  filename: Option<&str>,
  cwd: Option<&str>,
) -> Option<String> {
  let (Some(config), Some(filename), Some(cwd), Program::Module(module)) =
    (config, filename, cwd, program)
  else {
    return None;
  };
  let entry = page_id(filename, cwd, config)
    .filter(|_| !has_directive(module) && !has_cached_function(module) && !may_be_static(module));
  let segment = if config.explicit {
    let segments = explicit::Segments::collect(module);
    if !segments.has_route {
      return None;
    }
    let Some(opening) = entry
      .as_ref()
      .and_then(|_| explicit::route_segment(module, &segments))
    else {
      return Some(format!(
        r#"gt-next in {filename}: GTSegment with experimentalScope="route" inherits translations from an enclosing layout or the root. Return it directly and unconditionally from the default server page or non-root layout, outside cached or static routes."#
      ));
    };
    Some(opening)
  } else {
    None
  };
  let id = format!("{}{}", config.id_prefix, encode_page_id(&entry?));
  let file = encode_page_id(&page_file(filename));
  if let Some(segment) = segment {
    segment
      .attrs
      .extend([segment_attr("id", &id), segment_attr("file", &file)]);
    return None;
  }
  let Some((index, replacement)) =
    module.body.iter().enumerate().find_map(|(index, item)| {
      unexport_page(item, module).map(|replacement| (index, replacement))
    })
  else {
    return None;
  };
  module.body.splice(index..=index, replacement);
  module.body.push(segment_page(&id, &file));
  module.body.insert(0, segment_import());
  None
}

#[cfg(test)]
mod tests {
  use super::*;
  use swc_core::common::{sync::Lrc, FileName, Mark, SourceMap};
  use swc_core::ecma::codegen::{to_code_default, Node};
  use swc_core::ecma::parser::{Parser, StringInput, Syntax, TsSyntax};
  use swc_core::ecma::transforms::base::resolver;
  use swc_core::ecma::visit::VisitMutWith;

  const ROOT: &str = "/repo";
  const CWD: &str = "/repo/apps/web";
  const PAGE: &str = "/repo/apps/web/app/orders/page.tsx";
  const ID_PREFIX: &str = "test-page:";

  const PAGES: &[&str] = &[
    "app/page.js",
    "app/page.tsx",
    "app/orders/page.tsx",
    "app/orders/layout.tsx",
    "app/orders/page.page.tsx",
    "app/page.page.tsx",
    "app/orders/page.mdx",
    "app/(shop)/cart/page.tsx",
    "app/item/[id]/page.jsx",
    "app/dash/@panel/page.ts",
    "app/web/page.tsx",
    "app/%5Flib/page.tsx",
    "src/app/orders/page.tsx",
  ];

  fn config(app_dir: &str, page_extensions: &[&str]) -> PageSegmentsConfig {
    PageSegmentsConfig {
      explicit: false,
      root: ROOT.to_string(),
      app_dir: app_dir.to_string(),
      pages: PAGES.iter().map(|page| page.to_string()).collect(),
      page_extensions: page_extensions
        .iter()
        .map(|extension| extension.to_string())
        .collect(),
      id_prefix: ID_PREFIX.to_string(),
    }
  }

  fn app() -> PageSegmentsConfig {
    config("app", &["tsx", "ts", "jsx", "js"])
  }

  fn parse(code: &str) -> Module {
    let cm: Lrc<SourceMap> = Default::default();
    let file = cm.new_source_file(FileName::Anon.into(), code.to_string());
    let syntax = Syntax::Typescript(TsSyntax {
      tsx: true,
      ..Default::default()
    });
    Parser::new(syntax, StringInput::from(&*file), None)
      .parse_module()
      .map_err(|error| format!("{error:?}"))
      .unwrap_or_else(|error| panic!("{error}"))
  }

  fn code(node: &impl Node) -> String {
    to_code_default(Default::default(), None, node)
  }

  /// Transforms `code` after the resolver, as SWC runs a plugin.
  fn transformed(code: &str, filename: &str, config: Option<&PageSegmentsConfig>) -> Module {
    swc_core::common::GLOBALS.set(&Default::default(), || {
      let mut program = Program::Module(parse(code));
      program.visit_mut_with(&mut resolver(Mark::new(), Mark::new(), true));
      let _ = transform(&mut program, config, Some(filename), Some(CWD));
      match program {
        Program::Module(module) => module,
        Program::Script(_) => panic!("not a module"),
      }
    })
  }

  /// What a wrapped page renders, read from its structure rather than from
  /// the names the plugin gives its bindings.
  #[derive(Debug, PartialEq)]
  struct WrappedPage {
    id: String,
    file: String,
    page: String,
    rest: String,
  }

  fn read_wrapped_page(module: &Module) -> Option<WrappedPage> {
    let (import_index, segment) = module.body.iter().enumerate().find_map(|(index, item)| {
      let ModuleItem::ModuleDecl(ModuleDecl::Import(import)) = item else {
        return None;
      };
      if import.src.value != SEGMENT_SOURCE {
        return None;
      }
      match import.specifiers.as_slice() {
        [ImportSpecifier::Named(ImportNamedSpecifier {
          local,
          imported: Some(ModuleExportName::Ident(imported)),
          ..
        })]
          if imported.sym == SEGMENT_IMPORTED =>
        {
          Some((index, local.sym.clone()))
        }
        _ => None,
      }
    })?;
    let (wrapper_index, id, file, page_name) =
      module.body.iter().enumerate().find_map(|(index, item)| {
        let ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
          decl: DefaultDecl::Fn(FnExpr { function, .. }),
          ..
        })) = item
        else {
          return None;
        };
        let [Param {
          pat: Pat::Ident(props),
          ..
        }] = function.params.as_slice()
        else {
          return None;
        };
        let [Stmt::Return(ReturnStmt {
          arg: Some(rendered),
          ..
        })] = function.body.as_ref()?.stmts.as_slice()
        else {
          return None;
        };
        let Expr::JSXElement(outer) = &**rendered else {
          return None;
        };
        let JSXElementName::Ident(outer_name) = &outer.opening.name else {
          return None;
        };
        let [JSXAttrOrSpread::JSXAttr(JSXAttr {
          name: JSXAttrName::Ident(id_attribute),
          value: Some(JSXAttrValue::Str(id)),
          ..
        }), JSXAttrOrSpread::JSXAttr(JSXAttr {
          name: JSXAttrName::Ident(file_attribute),
          value: Some(JSXAttrValue::Str(file)),
          ..
        })] = outer.opening.attrs.as_slice()
        else {
          return None;
        };
        let [JSXElementChild::JSXElement(inner)] = outer.children.as_slice() else {
          return None;
        };
        let JSXElementName::Ident(inner_name) = &inner.opening.name else {
          return None;
        };
        let [JSXAttrOrSpread::SpreadElement(SpreadElement { expr: spread, .. })] =
          inner.opening.attrs.as_slice()
        else {
          return None;
        };
        let forwards_props = matches!(&**spread, Expr::Ident(spread) if spread.sym == props.sym);
        (outer_name.sym == segment
          && &*id_attribute.sym == "id"
          && &*file_attribute.sym == "file"
          && forwards_props
          && inner.children.is_empty())
        .then(|| {
          (
            index,
            id.value.to_string_lossy().into_owned(),
            file.value.to_string_lossy().into_owned(),
            inner_name.sym.clone(),
          )
        })
      })?;
    let (binding_index, page) = module.body.iter().enumerate().find_map(|(index, item)| {
      let ModuleItem::Stmt(Stmt::Decl(Decl::Var(var))) = item else {
        return None;
      };
      match var.decls.as_slice() {
        [VarDeclarator {
          name: Pat::Ident(name),
          init: Some(init),
          ..
        }] if name.sym == page_name => Some((index, code(&**init))),
        _ => None,
      }
    })?;
    let rest = Module {
      body: module
        .body
        .iter()
        .enumerate()
        .filter(|(index, _)| ![import_index, wrapper_index, binding_index].contains(index))
        .map(|(_, item)| item.clone())
        .collect(),
      ..module.clone()
    };
    Some(WrappedPage {
      id,
      file,
      page,
      rest: code(&rest),
    })
  }

  fn expression(source: &str) -> String {
    let module = parse(&format!("const page = {source};"));
    match module.body.as_slice() {
      [ModuleItem::Stmt(Stmt::Decl(Decl::Var(var)))] => {
        code(&**var.decls[0].init.as_ref().expect("an initializer"))
      }
      _ => panic!("not an expression: {source}"),
    }
  }

  fn explicit_app() -> PageSegmentsConfig {
    PageSegmentsConfig {
      explicit: true,
      ..app()
    }
  }

  fn assert_unchanged(source: &str, file: &str) {
    let module = transformed(source, file, Some(&explicit_app()));
    assert_eq!(code(&module), code(&parse(source)), "{source}");
  }

  #[test]
  fn marks_only_the_authored_opening_tag_in_explicit_mode() {
    let segment = r#"<Scope experimentalScope="route">{visible ? children : <Empty />}</Scope>"#;
    let marked = r#"<Scope experimentalScope="route" id="test-page:app/orders/layout" file="apps/web/app/orders/layout">{visible ? children : <Empty />}</Scope>"#;
    for page in [
      "export default async function Layout({children}: Props) { const visible = await check(); return ($); }",
      "export default function ({children}) { return $; }",
      "export default ({children}) => ($);",
      "export default async ({children}) => { return $; };",
      "export default (function Layout({children}) { return $; });",
      "export default function Layout({children}) { function helper(){return false} const f = () => {return 1}; return $; }",
    ] {
      let source = format!(
        "export const dynamic = 'force-dynamic';\n{page}\nimport {{GTSegment as Scope}} from 'gt-next';"
      );
      let actual = transformed(
        &source.replace('$', segment),
        "apps/web/app/orders/layout.tsx",
        Some(&explicit_app()),
      );
      assert_eq!(code(&actual), code(&parse(&source.replace('$', marked))), "{page}");
    }
  }

  #[test]
  fn explicit_pages_use_the_same_encoded_markers_as_wrapped_pages() {
    let source = r#"import { GTSegment } from "gt-next";
      export default () => <GTSegment experimentalScope="route"><Page /></GTSegment>;"#;
    for (file, config) in [
      ("apps/web/app/(shop)/cart/page.tsx", app()),
      ("apps/web/app/item/[id]/page.jsx", app()),
      (
        "apps/web/src/app/orders/page.tsx",
        config("src/app", &["tsx"]),
      ),
      (
        "apps/web/app/orders/page.page.tsx",
        config("app", &["page.tsx"]),
      ),
    ] {
      let wrapped = read_wrapped_page(&transformed(source, file, Some(&config)))
        .unwrap_or_else(|| panic!("missing automatic wrapper for {file}"));
      let actual = transformed(
        source,
        file,
        Some(&PageSegmentsConfig {
          explicit: true,
          ..config
        }),
      );
      let expected = source.replace(
        r#"experimentalScope="route""#,
        &format!(
          r#"experimentalScope="route" id="{}" file="{}""#,
          wrapped.id, wrapped.file
        ),
      );
      assert_eq!(code(&actual), code(&parse(&expected)), "{file}");
    }
    assert_eq!(code(&transformed(source, PAGE, None)), code(&parse(source)));
  }

  #[test]
  fn a_second_import_can_provide_a_manual_catalog_but_no_second_route_marker() {
    let source = r#"import { GTSegment as S, GTSegment as Inner } from 'gt-next';
      export default () => <S experimentalScope="route"><Inner translations={catalog}>Hi</Inner></S>;"#;
    let expected = source.replace(
      r#"experimentalScope="route""#,
      r#"experimentalScope="route" id="test-page:app/orders/page" file="/repo/apps/web/app/orders/page""#,
    );
    let actual = transformed(source, PAGE, Some(&explicit_app()));
    assert_eq!(code(&actual), code(&parse(&expected)));
    assert_unchanged(
      &source.replace("translations={catalog}", r#"experimentalScope="route""#),
      PAGE,
    );
  }

  #[test]
  fn react_keys_do_not_change_the_route_or_manual_catalog() {
    for tags in [
      r#"<S key="page" experimentalScope="route"><S translations={catalog} key={id}>Hi</S></S>"#,
      r#"<S experimentalScope="route" key={id}><S key="inner" translations={catalog}>Hi</S></S>"#,
    ] {
      let source =
        format!("import {{ GTSegment as S }} from 'gt-next'; export default () => {tags};");
      let expected = source.replacen(
        "><S ",
        r#" id="test-page:app/orders/page" file="/repo/apps/web/app/orders/page"><S "#,
        1,
      );
      let actual = transformed(&source, PAGE, Some(&explicit_app()));
      assert_eq!(code(&actual), code(&parse(&expected)));
    }
  }

  #[test]
  fn explicit_mode_never_wraps_or_promotes_an_unmarked_or_ambiguous_segment() {
    for body in [
      "return <Content />;",
      "return <S>{children}</S>;",
      "return <S translations={catalog}>{children}</S>;",
      "return <S experimentalScope='root'>{children}</S>;",
      "return <S experimentalScope='wrong'>{children}</S>;",
      "return <S experimentalScope={scope}>{children}</S>;",
      "return <S experimentalScope={'route'}>{children}</S>;",
      "return <S experimentalScope='route' translations={catalog}>{children}</S>;",
      "return <S experimentalScope='route' experimentalScope='route'>{children}</S>;",
      "return <S key='a' experimentalScope='route' experimentalScope='route'>{children}</S>;",
      "return <S key='a' experimentalScope='route' {...props}>{children}</S>;",
      "return <S experimentalScope='route'><S key='b' translations={catalog} {...props}>Hi</S></S>;",
      "return <S experimentalScope='route' id='custom'>{children}</S>;",
      "return <S experimentalScope='route' {...props}>{children}</S>;",
      "return <S {...props} experimentalScope='route'>{children}</S>;",
      "return <S experimentalScope='route' />;",
      "return <div><S experimentalScope='route'>{children}</S></div>;",
      "return ok ? <S experimentalScope='route'>{children}</S> : null;",
      "if(ok) return <S experimentalScope='route'>{children}</S>;",
      "if(!ok) return null; return <S experimentalScope='route'>{children}</S>;",
      "try { if(ok) return null; } finally {} return <S experimentalScope='route'>{children}</S>;",
      "return <S experimentalScope='route'><S experimentalScope='route'>{children}</S></S>;",
      "const Other = () => <S experimentalScope='route'>alt</S>; return <S experimentalScope='route'>{children}</S>;",
      "const S = Other; return <S experimentalScope='route'>{children}</S>;",
      "const Alias = S; return <Alias experimentalScope='route'>{children}</Alias>;",
    ] {
      let source = format!(
        "import {{GTSegment as S}} from 'gt-next'; export default function Layout({{children}}) {{ {body} }}"
      );
      assert_unchanged(&source, PAGE);
    }
  }

  #[test]
  fn explicit_mode_requires_a_direct_value_import_and_default_component() {
    for import in [
      "import type { GTSegment as S } from 'gt-next';",
      "import { type GTSegment as S } from 'gt-next';",
      "import { GTSegment as S } from './ui';",
      "import { GTSegment as S } from 'gt-next/experimental';",
      "import { Other as S } from 'gt-next';",
      "import S from 'gt-next';",
      "const S = View;",
    ] {
      assert_unchanged(
        &format!("{import} export default () => <S experimentalScope='route'>Hi</S>;"),
        PAGE,
      );
    }
    let segment = "<S experimentalScope='route'>Hi</S>";
    for render in [
      "export default ({S}) => $;",
      "export default (function S() { return $; });",
      "export default function Page() { return $; } Page = Other;",
      "export default function* Page() { return $; }",
      "export default memo(() => $);",
      "const Page = () => $; export default Page;",
      "const Page = () => $; export { default } from './other';",
    ] {
      let source = format!(
        "import {{ GTSegment as S }} from 'gt-next'; {}",
        render.replace('$', segment)
      );
      assert_unchanged(&source, PAGE);
    }
    assert_unchanged(
      "import { GTSegment as s } from 'gt-next'; export default () => <s experimentalScope='route'>Hi</s>;",
      PAGE,
    );
  }

  #[test]
  fn warns_only_when_a_handwritten_route_cannot_be_marked() {
    swc_core::common::GLOBALS.set(&Default::default(), || {
      let warning = |source: &str, file: &str| {
        let mut program = Program::Module(parse(source));
        program.visit_mut_with(&mut resolver(Mark::new(), Mark::new(), true));
        transform(&mut program, Some(&explicit_app()), Some(file), Some(CWD))
      };
      let page = "import { GTSegment as S } from 'gt-next'; export default () => <S experimentalScope='route'>Hi</S>;";
      assert_eq!(warning(page, PAGE), None);
      assert_eq!(warning(&page.replace("'route'", "'root'"), PAGE), None);
      assert_eq!(warning(&page.replace("gt-next", "./ui"), PAGE), None);
      assert_eq!(warning(&page.replace("() =>", "({S}) =>"), PAGE), None);
      let warning_text = warning(&page.replace("=>", "=> ok &&"), PAGE).unwrap();
      assert!(warning_text.contains(PAGE));
      assert!(warning_text.contains("inherits translations"));
      assert!(warning(page, "apps/web/app/layout.tsx").is_some());
      assert!(warning(&format!("'use cache'; {page}"), PAGE).is_some());
    });
  }

  #[test]
  fn explicit_segments_respect_the_existing_route_and_cache_guards() {
    let source = "import {GTSegment} from 'gt-next'; export default function Page(){return <GTSegment experimentalScope='route'>Hi</GTSegment>;}";
    for prefix in [
      "'use client';",
      "'use cache';",
      "function helper(){ 'use cache: private'; return 1; }",
      "export const dynamic = 'force-static';",
      "export const dynamic = mode;",
    ] {
      assert_unchanged(&format!("{prefix} {source}"), PAGE);
    }
    for file in [
      "apps/web/app/layout.tsx",
      "apps/web/app/orders/loading.tsx",
      "apps/web/app/_private/page.tsx",
      "apps/web/src/ui/section.tsx",
      "apps/web/app/unlisted/page.tsx",
    ] {
      assert_unchanged(source, file);
    }
  }

  #[test]
  fn wraps_each_supported_default_export() {
    let named_exports = "export const dynamic = 'force-dynamic';\nexport async function generateMetadata() { return {}; }";
    for (page, page_expression, declarations) in [
      (
        "export default function Orders(props) { return <p />; }",
        "Orders",
        "function Orders(props) { return <p />; }",
      ),
      (
        "export default async function Orders() { return <p />; }",
        "Orders",
        "async function Orders() { return <p />; }",
      ),
      (
        "export default function () { return <p />; }",
        "function () { return <p />; }",
        "",
      ),
      (
        "const Orders = () => <p />;\nexport default Orders;",
        "Orders",
        "const Orders = () => <p />;",
      ),
      (
        "let Orders = async function () { return <p />; };\nexport default Orders;",
        "Orders",
        "let Orders = async function () { return <p />; };",
      ),
      (
        "export default Orders;\nexport function Orders() { return <p />; }",
        "Orders",
        "export function Orders() { return <p />; }",
      ),
      (
        "export default async ({ params }) => <p>{(await params).id}</p>;",
        "async ({ params }) => <p>{(await params).id}</p>",
        "",
      ),
    ] {
      assert_eq!(
        read_wrapped_page(&transformed(
          &format!("{named_exports}\n{page}"),
          PAGE,
          Some(&app())
        )),
        Some(WrappedPage {
          id: format!("{ID_PREFIX}app/orders/page"),
          file: "/repo/apps/web/app/orders/page".to_string(),
          page: expression(page_expression),
          rest: code(&parse(&format!("{named_exports}\n{declarations}"))),
        }),
        "{page}"
      );
    }
  }

  #[test]
  fn wraps_only_a_page_whose_dynamic_export_cannot_make_it_static() {
    let page = "export default function Orders() { return <p />; }";
    for (exports, wraps) in [
      ("", true),
      ("export const dynamic = 'auto';", true),
      ("export const dynamic = \"force-dynamic\";", true),
      (
        "export const revalidate = 60, dynamic = 'force-dynamic';",
        true,
      ),
      ("const dynamic = 'force-static';", true),
      ("export const dynamic = 'force-static';", false),
      ("export const dynamic = 'error';", false),
      (
        "export const revalidate = 60, dynamic = 'force-static';",
        false,
      ),
      ("export const dynamic = `force-static`;", false),
      ("export const dynamic = `force-dynamic`;", false),
      ("export const dynamic = mode;", false),
      ("export const dynamic = 'force-dynamic' as const;", false),
      ("export const dynamic = 'unknown';", false),
      ("export let dynamic = 'auto';", false),
      ("export const { dynamic } = config;", false),
      (
        "const dynamic = 'force-dynamic';\nexport { dynamic };",
        false,
      ),
      (
        "const mode = 'force-dynamic';\nexport { mode as dynamic };",
        false,
      ),
      ("export { dynamic } from './config';", false),
      ("export * from './config';", false),
    ] {
      let code_before = format!("{exports}\n{page}");
      let module = transformed(&code_before, PAGE, Some(&app()));
      assert_eq!(read_wrapped_page(&module).is_some(), wraps, "{exports}");
      if !wraps {
        assert_eq!(code(&module), code(&parse(&code_before)), "{exports}");
      }
    }
  }

  #[test]
  fn wraps_no_named_default_function_that_the_module_reassigns() {
    let page = "export default function Orders() { return <p />; }";
    for (setup, wraps) in [
      ("Orders.displayName = 'Orders';", true),
      ("pages.Orders = Other;", true),
      ("function setup(Orders) { return Orders; }", true),
      ("function setup(Orders) { Orders = Other; }", true),
      ("Orders = Other;", false),
      ("(Orders) = Other;", false),
      ("(Orders as any) = Other;", false),
      ("Orders ||= Other;", false),
      ("Orders++;", false),
      ("[Orders] = [Other];", false),
      ("({ page: Orders } = pages);", false),
      ("({ Orders = Other } = pages);", false),
      ("for (Orders of pages) {}", false),
      ("function setup() { Orders = Other; }", false),
    ] {
      let code_before = format!("{page}\n{setup}");
      let module = transformed(&code_before, PAGE, Some(&app()));
      assert_eq!(read_wrapped_page(&module).is_some(), wraps, "{setup}");
      if !wraps {
        assert_eq!(code(&module), code(&parse(&code_before)), "{setup}");
      }
    }
  }

  #[test]
  fn wraps_a_layout_below_the_root_layout() {
    let layout = read_wrapped_page(&transformed(
      "export default function Layout({ children }) { return <section>{children}</section>; }",
      "/repo/apps/web/app/orders/layout.tsx",
      Some(&app()),
    ));
    assert_eq!(
      layout.map(|layout| layout.id),
      Some(format!("{ID_PREFIX}app/orders/layout"))
    );
  }

  #[test]
  fn writes_the_file_name_it_received_beside_the_id() {
    for (filename, file) in [
      (
        "apps/web/app/(shop)/cart/page.tsx",
        "apps/web/app/%28shop%29/cart/page",
      ),
      (
        "/repo/apps/web/app/page.page.tsx",
        "/repo/apps/web/app/page.page",
      ),
      (
        "apps\\web\\app\\orders\\page.tsx",
        "apps/web/app/orders/page",
      ),
    ] {
      let page = read_wrapped_page(&transformed(
        "export default function Page() { return <p />; }",
        filename,
        Some(&config("app", &["tsx", "page.tsx"])),
      ));
      assert_eq!(
        page.map(|page| page.file).as_deref(),
        Some(file),
        "{filename}"
      );
    }
  }

  #[test]
  fn leaves_files_it_does_not_wrap_unchanged() {
    let page = "export default function Page() { return <p />; }";
    for (code_before, filename, config) in [
      (format!("'use client';\n{page}"), PAGE, app()),
      (format!("\"use server\";\n{page}"), PAGE, app()),
      (format!("'use cache';\n{page}"), PAGE, app()),
      (
        "export default async function Page() { 'use cache'; return <p />; }".to_string(),
        PAGE,
        app(),
      ),
      (
        "async function load() { 'use cache: remote'; return 1; }\nexport default function Page() { return <p />; }".to_string(),
        PAGE,
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/web/app/layout.tsx",
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/web/app/orders/template.tsx",
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/web/app/orders/page.test.tsx",
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/web/app/orders/page.tsx/__nextjs-internal-proxy.mjs",
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/web/pages/orders/page.tsx",
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/web/src/app/orders/page.tsx",
        app(),
      ),
      (
        page.to_string(),
        "/repo/apps/other/app/orders/page.tsx",
        app(),
      ),
      (
        "export default function amount() { return 41; }".to_string(),
        "app/orders/page.tsx",
        app(),
      ),
      (page.to_string(), PAGE, config("app", &["js"])),
      (
        "export class Page {}\nexport { Page as default };".to_string(),
        PAGE,
        app(),
      ),
      ("export default class Page {}".to_string(), PAGE, app()),
      (
        "import Page from './cached';\nexport default Page;".to_string(),
        PAGE,
        app(),
      ),
      ("export default withAuth(Page);".to_string(), PAGE, app()),
      (
        "const Page = withAuth(function () { return <p />; });\nexport default Page;".to_string(),
        PAGE,
        app(),
      ),
      (
        "var Page = () => <p />;\nexport default Page;".to_string(),
        PAGE,
        app(),
      ),
      ("export default Page;".to_string(), PAGE, app()),
      ("export const metadata = {};".to_string(), PAGE, app()),
    ] {
      assert_eq!(
        code(&transformed(&code_before, filename, Some(&config))),
        code(&parse(&code_before)),
        "{filename}: {code_before}"
      );
    }
  }

  #[test]
  fn leaves_every_file_unchanged_without_the_option() {
    let page = "export default function Page() { return <p />; }";
    assert_eq!(code(&transformed(page, PAGE, None)), code(&parse(page)));
  }

  #[test]
  fn names_pages_as_turbopack_names_their_entries() {
    let src_app = config("src/app", &["tsx", "ts", "jsx", "js"]);
    let rooted = |root: &str, config: PageSegmentsConfig| PageSegmentsConfig {
      root: root.to_string(),
      ..config
    };
    for (filename, cwd, config, id) in [
      (PAGE, CWD, app(), Some("app/orders/page")),
      (
        "/repo/apps/web/app/orders/layout.tsx",
        CWD,
        app(),
        Some("app/orders/layout"),
      ),
      // a root layout, which the config leaves out of the files to wrap
      ("/repo/apps/web/app/layout.tsx", CWD, app(), None),
      ("/repo/apps/web/app/page.js", CWD, app(), Some("app/page")),
      (
        "repo/apps/web/app/(shop)/cart/page.tsx",
        CWD,
        rooted("/", app()),
        Some("app/(shop)/cart/page"),
      ),
      (
        "apps/web/app/item/[id]/page.jsx",
        CWD,
        app(),
        Some("app/item/[id]/page"),
      ),
      (
        "web/app/dash/@panel/page.ts",
        CWD,
        rooted("/repo/apps/", app()),
        Some("app/dash/@panel/page"),
      ),
      (
        "app/orders/page.tsx",
        CWD,
        rooted(CWD, app()),
        Some("app/orders/page"),
      ),
      // The workspace root's own app folder, named as the project's page.
      ("app/orders/page.tsx", CWD, app(), None),
      ("app/gt-review-helper/page.ts", CWD, app(), None),
      // A project in a directory named app.
      (
        "app/page.tsx",
        "/srv/app",
        rooted("/srv/app", app()),
        Some("app/page"),
      ),
      (
        "app/app/orders/page.tsx",
        "/srv/app",
        rooted("/srv", app()),
        Some("app/orders/page"),
      ),
      (
        "app/orders/page.tsx",
        "/srv/app",
        rooted("/srv", app()),
        None,
      ),
      ("/repo/apps/web/app/orders/list/page.tsx", CWD, app(), None),
      (
        "src/app/orders/page.tsx",
        "/srv",
        rooted("/srv", src_app.clone()),
        Some("app/orders/page"),
      ),
      (
        "/repo/apps/web/src/app/orders/page.tsx",
        CWD,
        src_app.clone(),
        Some("app/orders/page"),
      ),
      (
        "web\\app\\orders\\page.tsx",
        "C:\\repo\\web",
        rooted("C:\\repo", app()),
        Some("app/orders/page"),
      ),
      (
        "C:\\repo\\web\\app\\orders\\page.tsx",
        "C:\\repo\\web",
        app(),
        Some("app/orders/page"),
      ),
      (
        "/repo/apps/web/app/orders/page.page.tsx",
        CWD,
        config("app", &["page.tsx"]),
        Some("app/orders/page"),
      ),
      (
        "/repo/apps/web/app/orders/page.tsx",
        CWD,
        config("app", &["page.tsx"]),
        None,
      ),
      ("/repo/apps/web/app/orders/page.mdx", CWD, app(), None),
      ("/repo/apps/web/app/_lib/page.ts", CWD, app(), None),
      ("/repo/apps/web/app/_lib/reports/page.ts", CWD, app(), None),
      (
        "/repo/apps/web/app/orders/_components/page.tsx",
        CWD,
        app(),
        None,
      ),
      (
        "/repo/apps/web/src/app/_lib/page.tsx",
        CWD,
        src_app.clone(),
        None,
      ),
      (
        "/repo/apps/web/app/%5Flib/page.tsx",
        CWD,
        app(),
        Some("app/%5Flib/page"),
      ),
      (
        "/repo/_apps/web/app/orders/page.tsx",
        "/repo/_apps/web",
        app(),
        Some("app/orders/page"),
      ),
      (
        "/repo/apps/web/app/orders/page.tsx",
        "/repo/apps/we",
        app(),
        None,
      ),
      ("/repo/apps/web/app/page.tsx", CWD, src_app, None),
    ] {
      assert_eq!(
        page_id(filename, cwd, &config).as_deref(),
        id,
        "{filename} from {} in {cwd}",
        config.root
      );
    }
  }

  #[test]
  fn encodes_page_ids_as_the_build_step_does() {
    let vectors: Vec<(String, String)> = serde_json::from_str(include_str!(
      "../../src/plugin/__tests__/pageIdEncodings.json"
    ))
    .unwrap_or_else(|error| panic!("{error}"));
    for (id, encoded) in vectors {
      assert_eq!(encode_page_id(&id), encoded, "{id}");
    }
  }

  #[test]
  fn reads_the_option_from_the_plugin_config() {
    let page_segments = |json: &str| {
      serde_json::from_str::<crate::config::PluginConfig>(json)
        .map(|config| {
          config
            .page_segments
            .map(|page_segments| format!("{page_segments:?}"))
        })
        .ok()
    };
    assert_eq!(page_segments("{}"), Some(None));
    let explicit = serde_json::from_str::<crate::config::PluginConfig>(
      r#"{"pageSegments":{"explicit":true,"root":"/repo","appDir":"app","pages":[],"pageExtensions":["tsx"],"idPrefix":"gt-next-page:"}}"#,
    ).unwrap_or_else(|error| panic!("{error}"));
    assert!(explicit.page_segments.is_some_and(|config| config.explicit));
    assert_eq!(
      page_segments(
        r#"{"pageSegments":{"root":"/repo","appDir":"src/app","pages":["src/app/page.tsx"],"pageExtensions":["tsx","mdx"],"idPrefix":"gt-next-page:"}}"#
      ),
      Some(Some(format!(
        "{:?}",
        PageSegmentsConfig {
          explicit: false,
          root: "/repo".to_string(),
          app_dir: "src/app".to_string(),
          pages: HashSet::from(["src/app/page.tsx".to_string()]),
          page_extensions: vec!["tsx".to_string(), "mdx".to_string()],
          id_prefix: "gt-next-page:".to_string(),
        }
      )))
    );
  }
}
