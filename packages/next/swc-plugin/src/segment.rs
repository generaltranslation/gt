use crate::{
  config::PluginConfig,
  logging::{LogLevel, Logger},
  visitor::TransformVisitor,
};
use serde::Deserialize;
use swc_core::{
  common::errors::HANDLER,
  ecma::{
    ast::*,
    visit::{Visit, VisitWith},
  },
};

const PROP: &str = "_experimentalSegmentId";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SegmentPaths {
  project_dir: String,
  project_prefix: String,
  app_dir: String,
  page_extensions: Option<Vec<String>>,
}

impl SegmentPaths {
  fn id(&self, file: &str) -> Option<String> {
    let file = file.strip_prefix("./").unwrap_or(file);
    let file = file.replace('\\', "/");
    let prefix = if file.starts_with('/') || file.as_bytes().get(1) == Some(&b':') {
      &self.project_dir
    } else {
      &self.project_prefix
    };
    let path = if prefix.is_empty() {
      file.as_str()
    } else {
      file
        .strip_prefix(prefix.trim_end_matches('/'))?
        .strip_prefix('/')?
    };
    let entry = path.strip_prefix(&self.app_dir)?.strip_prefix('/')?;
    if entry
      .split('/')
      .any(|s| matches!(s, "" | "." | ".." | "node_modules") || s.starts_with('_'))
    {
      return None;
    }
    let (id, extension) = path.rsplit_once('.')?;
    if !matches!(id.rsplit('/').next()?, "page" | "layout")
      || !matches!(extension, "js" | "jsx" | "ts" | "tsx")
      || self
        .page_extensions
        .as_ref()
        .is_some_and(|exts| !exts.iter().any(|e| e == extension))
    {
      return None;
    }
    Some(id.to_owned())
  }
}

#[derive(Default)]
struct Segments {
  named: Vec<Id>,
  namespaces: Vec<Id>,
  count: usize,
  bare: bool,
  default_binding: Option<Id>,
  references: usize,
}

impl Segments {
  fn matches(&self, name: &JSXElementName) -> bool {
    match name {
      JSXElementName::Ident(id) => self.named.contains(&id.to_id()),
      JSXElementName::JSXMemberExpr(member) if member.prop.sym == "GTSegment" => {
        matches!(&member.obj, JSXObject::Ident(id) if self.namespaces.contains(&id.to_id()))
      }
      _ => false,
    }
  }
}

impl Visit for Segments {
  fn visit_ident(&mut self, id: &Ident) {
    if self
      .default_binding
      .as_ref()
      .is_some_and(|local| *local == id.to_id())
    {
      self.references += 1;
    }
  }

  fn visit_jsx_opening_element(&mut self, opening: &JSXOpeningElement) {
    if self.matches(&opening.name) {
      self.count += 1;
      self.bare |= !opening.attrs.iter().any(|attr| {
        matches!(attr, JSXAttrOrSpread::JSXAttr(JSXAttr {name: JSXAttrName::Ident(id), ..})
          if matches!(id.sym.as_str(), PROP | "translations"))
      });
    }
    opening.visit_children_with(self);
  }
}

fn default_binding(decl: &ModuleDecl) -> Option<Id> {
  match decl {
    ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
      decl: DefaultDecl::Fn(f),
      ..
    }) => f.ident.as_ref().map(Ident::to_id),
    ModuleDecl::ExportDefaultExpr(export) => Some(export.expr.unwrap_parens().as_ident()?.to_id()),
    ModuleDecl::ExportNamed(export) if export.src.is_none() && !export.type_only => {
      export.specifiers.iter().find_map(|spec| match spec {
        ExportSpecifier::Named(spec)
          if !spec.is_type_only && spec.exported.as_ref()?.atom().as_str() == "default" =>
        {
          let ModuleExportName::Ident(id) = &spec.orig else {
            return None;
          };
          Some(id.to_id())
        }
        _ => None,
      })
    }
    _ => None,
  }
}

pub(super) fn inject(
  program: &mut Program,
  paths: &SegmentPaths,
  file: &str,
  config: &PluginConfig,
) {
  let (Program::Module(module), Some(id)) = (program, paths.id(file)) else {
    return;
  };
  let mut segments = Segments::default();
  for item in &module.body {
    if let ModuleItem::Stmt(Stmt::Expr(stmt)) = item {
      if matches!(&*stmt.expr, Expr::Lit(Lit::Str(s)) if s.value == "use client") {
        return;
      }
    }
    let ModuleItem::ModuleDecl(decl) = item else {
      continue;
    };
    if let Some(local) = default_binding(decl) {
      segments.default_binding = Some(local);
    }
    let ModuleDecl::Import(import) = decl else {
      continue;
    };
    if import.type_only || import.src.value != "gt-next" {
      continue;
    }
    for spec in &import.specifiers {
      match spec {
        ImportSpecifier::Namespace(ns) => segments.namespaces.push(ns.local.to_id()),
        ImportSpecifier::Named(named) if !named.is_type_only => {
          let name = named
            .imported
            .as_ref()
            .map_or_else(|| named.local.sym.clone(), |n| n.atom().into_owned());
          if name == "GTSegment" {
            segments.named.push(named.local.to_id());
          }
        }
        _ => {}
      }
    }
  }
  if segments.named.is_empty() && segments.namespaces.is_empty() {
    return;
  }
  module.visit_with(&mut segments);
  if !segments.bare {
    return;
  }
  if segments.count == 1 {
    if let Some(element) = returned_segment(module, &segments) {
      element
        .opening
        .attrs
        .push(TransformVisitor::create_attr(element, &id, PROP));
      return;
    }
  }
  if !config.disable_build_checks
    && Logger::new(config.log_level.clone()).is_level_enabled(&LogLevel::Warn)
  {
    HANDLER.with(|handler| handler.warn(&format!(
      "gt-next in {id}: Could not infer a GTSegment ID. Return one outer <GTSegment> without spreads from the default export, or pass an explicit ID or translations."
    )));
  }
}

fn returned_segment<'a>(module: &'a mut Module, segments: &Segments) -> Option<&'a mut JSXElement> {
  let result = module.body.iter_mut().find_map(|item| {
    let decl = match item {
      ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(default)) => {
        let DefaultDecl::Fn(f) = &mut default.decl else {
          return None;
        };
        if segments.references > 1 {
          return None;
        }
        return function_result(&mut f.function);
      }
      ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultExpr(default)) => {
        return expression_result(&mut default.expr)
      }
      ModuleItem::Stmt(Stmt::Decl(decl)) => decl,
      ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(export)) => &mut export.decl,
      _ => return None,
    };
    let local = segments.default_binding.as_ref()?;
    match decl {
      // A function declaration can be reassigned, so allow only its declaration and export.
      Decl::Fn(f) if f.ident.to_id() == *local && segments.references == 2 => {
        function_result(&mut f.function)
      }
      Decl::Var(var) if var.kind == VarDeclKind::Const => {
        let binding = var
          .decls
          .iter_mut()
          .find(|d| matches!(&d.name, Pat::Ident(i) if i.to_id() == *local))?;
        expression_result(binding.init.as_mut()?)
      }
      _ => None,
    }
  })?;
  let Expr::JSXElement(element) = result.unwrap_parens_mut() else {
    return None;
  };
  if !segments.matches(&element.opening.name)
    || element
      .opening
      .attrs
      .iter()
      .any(|a| matches!(a, JSXAttrOrSpread::SpreadElement(_)))
  {
    return None;
  }
  Some(element)
}

fn expression_result(expr: &mut Expr) -> Option<&mut Expr> {
  match expr.unwrap_parens_mut() {
    Expr::Fn(f) => function_result(&mut f.function),
    Expr::Arrow(arrow) => match &mut *arrow.body {
      #[cfg(feature = "swc-current")]
      ArrowFunctionBody::Expr(expr) => Some(expr),
      #[cfg(feature = "swc-current")]
      ArrowFunctionBody::FunctionBody(body) => block_result(&mut body.stmts),
      #[cfg(feature = "swc-legacy")]
      BlockStmtOrExpr::Expr(expr) => Some(expr),
      #[cfg(feature = "swc-legacy")]
      BlockStmtOrExpr::BlockStmt(body) => block_result(&mut body.stmts),
    },
    _ => None,
  }
}

fn function_result(f: &mut Function) -> Option<&mut Expr> {
  if f.is_generator {
    return None;
  }
  block_result(&mut f.body.as_mut()?.stmts)
}

fn block_result(stmts: &mut [Stmt]) -> Option<&mut Expr> {
  let (Stmt::Return(ret), before) = stmts.split_last_mut()? else {
    return None;
  };
  let mut early = EarlyReturn(false);
  before.visit_with(&mut early);
  if early.0 {
    return None;
  }
  ret.arg.as_deref_mut()
}

struct EarlyReturn(bool);

impl Visit for EarlyReturn {
  fn visit_return_stmt(&mut self, _: &ReturnStmt) {
    self.0 = true;
  }

  // Returns inside declarations and expressions belong to nested functions.
  fn visit_decl(&mut self, _: &Decl) {}
  fn visit_expr(&mut self, _: &Expr) {}
}

#[cfg(test)]
mod tests;
