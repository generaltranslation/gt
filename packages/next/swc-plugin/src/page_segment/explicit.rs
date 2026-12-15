use super::assigns;
use std::collections::HashSet;
use swc_core::ecma::ast::*;
use swc_core::ecma::visit::{Visit, VisitWith};

// Compare resolved bindings, so aliases work and shadowed names do not.
#[derive(Default)]
pub(super) struct Segments {
  imports: HashSet<Id>,
  candidates: usize,
  pub(super) has_route: bool,
}

impl Segments {
  pub(super) fn collect(module: &Module) -> Self {
    let mut segments = Self::default();
    segments.collect_imports(module);
    if !segments.imports.is_empty() {
      module.visit_with(&mut segments);
    }
    segments
  }

  fn collect_imports(&mut self, module: &Module) {
    for item in &module.body {
      let ModuleItem::ModuleDecl(ModuleDecl::Import(import)) = item else {
        continue;
      };
      if import.type_only || import.src.value != "gt-next" {
        continue;
      }
      for specifier in &import.specifiers {
        let ImportSpecifier::Named(named) = specifier else {
          continue;
        };
        let is_segment = match &named.imported {
          Some(ModuleExportName::Ident(id)) => id.sym == "GTSegment",
          Some(ModuleExportName::Str(s)) => s.value == "GTSegment",
          None => named.local.sym == "GTSegment",
        };
        if is_segment && !named.is_type_only {
          self.imports.insert(named.local.to_id());
        }
      }
    }
  }

  fn is_segment(&self, opening: &JSXOpeningElement) -> bool {
    matches!(&opening.name, JSXElementName::Ident(name)
      if !name.sym.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
      && self.imports.contains(&name.to_id()))
  }
}

impl Visit for Segments {
  fn visit_jsx_opening_element(&mut self, opening: &JSXOpeningElement) {
    // A nested manual catalog can override the translations of an outer route.
    if self.is_segment(opening)
      && !segment_prop(opening).is_some_and(|prop| named(prop, "translations"))
    {
      self.candidates += 1;
      self.has_route |= opening.attrs.iter().any(is_route_scope);
    }
    opening.visit_children_with(self);
  }
}

fn named(attr: &JSXAttrOrSpread, name: &str) -> bool {
  matches!(attr, JSXAttrOrSpread::JSXAttr(JSXAttr {
    name: JSXAttrName::Ident(id), ..
  }) if id.sym == name)
}

// React consumes key, so only the remaining props can select a catalog.
fn segment_prop(opening: &JSXOpeningElement) -> Option<&JSXAttrOrSpread> {
  let mut props = opening.attrs.iter().filter(|attr| !named(attr, "key"));
  let prop = props.next()?;
  props.next().is_none().then_some(prop)
}

fn is_route_scope(attr: &JSXAttrOrSpread) -> bool {
  matches!(attr, JSXAttrOrSpread::JSXAttr(JSXAttr {
    name: JSXAttrName::Ident(name),
    value: Some(JSXAttrValue::Str(value)),
    ..
  }) if name.sym == "experimentalScope" && value.value == "route")
}

#[derive(Default)]
struct EarlyReturn(bool);

impl Visit for EarlyReturn {
  fn visit_return_stmt(&mut self, _: &ReturnStmt) {
    self.0 = true;
  }

  // Returns within declarations and expressions belong to nested functions.
  fn visit_decl(&mut self, _: &Decl) {}
  fn visit_expr(&mut self, _: &Expr) {}
}

fn returned(stmts: &mut [Stmt]) -> Option<&mut Expr> {
  let (Stmt::Return(ret), preceding) = stmts.split_last_mut()? else {
    return None;
  };
  let mut early = EarlyReturn::default();
  preceding.visit_with(&mut early);
  if early.0 {
    return None;
  }
  ret.arg.as_deref_mut()
}

fn rendered(decl: &mut ModuleDecl) -> Option<&mut Expr> {
  let function = match decl {
    ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
      decl: DefaultDecl::Fn(f),
      ..
    }) => f,
    ModuleDecl::ExportDefaultExpr(export) => match export.expr.unwrap_parens_mut() {
      Expr::Fn(f) => f,
      Expr::Arrow(arrow) => {
        return match &mut *arrow.body {
          #[cfg(feature = "swc-current")]
          ArrowFunctionBody::FunctionBody(body) => returned(&mut body.stmts),
          #[cfg(feature = "swc-legacy")]
          BlockStmtOrExpr::BlockStmt(body) => returned(&mut body.stmts),
          #[cfg(feature = "swc-current")]
          ArrowFunctionBody::Expr(expr) => Some(expr),
          #[cfg(feature = "swc-legacy")]
          BlockStmtOrExpr::Expr(expr) => Some(expr),
        }
      }
      _ => return None,
    },
    _ => return None,
  };
  if function.function.is_generator {
    return None;
  }
  returned(&mut function.function.body.as_mut()?.stmts)
}

/// A route may claim an entry's hashes only if the exported component always
/// returns that segment around its entire rendered tree.
pub(super) fn route_segment<'a>(
  module: &'a mut Module,
  segments: &Segments,
) -> Option<&'a mut JSXOpeningElement> {
  if segments.candidates != 1 {
    return None;
  }
  let index = module.body.iter().position(|item| {
    matches!(
      item,
      ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(_) | ModuleDecl::ExportDefaultExpr(_))
    )
  })?;
  if let ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
    decl: DefaultDecl::Fn(FnExpr {
      ident: Some(name), ..
    }),
    ..
  })) = &module.body[index]
  {
    if assigns(module, &name.to_id()) {
      return None;
    }
  }
  let ModuleItem::ModuleDecl(decl) = &mut module.body[index] else {
    return None;
  };
  let Expr::JSXElement(element) = rendered(decl)?.unwrap_parens_mut() else {
    return None;
  };
  let opening = &mut element.opening;
  if element.children.is_empty() || !segments.is_segment(opening) {
    return None;
  }
  segment_prop(opening)
    .is_some_and(is_route_scope)
    .then_some(opening)
}
