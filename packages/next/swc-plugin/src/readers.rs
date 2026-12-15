//! Positive identification uses SWC's resolved IDs, including the syntax context of a shadowed name.

use std::collections::HashMap;
use swc_core::ecma::{
  ast::*,
  visit::{Visit, VisitWith},
};

pub(crate) const SOURCES: &[&str] = &[
  "gt-next",
  "gt-next/server",
  "gt-react",
  "gt-react/spa",
  "gt-react-native",
  "gt-tanstack-start",
  "gt-node",
  "gt-i18n",
  "@generaltranslation/react-core/pure",
  "@generaltranslation/react-core/hooks",
];

pub(crate) fn unwrap_ts(expr: &Expr) -> &Expr {
  expr.unwrap_with(|e| match e {
    Expr::Paren(e) => Some(&e.expr),
    Expr::TsAs(e) => Some(&e.expr),
    Expr::TsSatisfies(e) => Some(&e.expr),
    Expr::TsNonNull(e) => Some(&e.expr),
    Expr::TsTypeAssertion(e) => Some(&e.expr),
    Expr::TsConstAssertion(e) => Some(&e.expr),
    _ => None,
  })
}

const HELPERS: &[&str] = &[
  "num", "date", "time", "plural", "ordinal", "select", "part", "n",
];

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Reader {
  Gt,
  T,
  Hook,
  Msg,
  Derive,
  DeriveComponent,
  Helper(&'static str),
  React,
  CreateElement,
  CloneElement,
  Runtime,
  Jsx,
}

impl Reader {
  fn member(self, name: &str) -> Option<Self> {
    match (self, name) {
      (Self::Gt, "T") => Some(Self::T),
      (Self::Gt, "useGT") => Some(Self::Hook),
      (Self::Gt, "msg") => Some(Self::Msg),
      (Self::Gt, "derive") => Some(Self::Derive),
      (Self::Gt, "Derive") => Some(Self::DeriveComponent),
      (Self::Gt, name) => HELPERS
        .iter()
        .find(|h| **h == name)
        .copied()
        .map(Self::Helper),
      (Self::React, "createElement") => Some(Self::CreateElement),
      (Self::React, "cloneElement") => Some(Self::CloneElement),
      (Self::Runtime, "jsx" | "jsxs") => Some(Self::Jsx),
      _ => None,
    }
  }
}

#[derive(Default)]
pub(crate) struct Readers {
  bindings: HashMap<Id, Reader>,
  pub has_clones: bool,
}

impl Readers {
  pub fn collect(program: &Program) -> Self {
    let mut readers = Self::default();
    let Program::Module(module) = program else {
      return readers;
    };
    for item in &module.body {
      let ModuleItem::ModuleDecl(ModuleDecl::Import(import)) = item else {
        continue;
      };
      if import.type_only {
        continue;
      }
      let namespace = match import.src.value.as_str() {
        Some("react") => Reader::React,
        Some("react/jsx-runtime") => Reader::Runtime,
        Some(src) if SOURCES.contains(&src) => Reader::Gt,
        _ => continue,
      };
      for spec in &import.specifiers {
        let (id, value) = match spec {
          ImportSpecifier::Namespace(ns) => (&ns.local, namespace),
          ImportSpecifier::Default(d) if namespace == Reader::React => (&d.local, namespace),
          ImportSpecifier::Named(named) if !named.is_type_only => {
            let name = match &named.imported {
              Some(ModuleExportName::Ident(id)) => id.sym.as_str(),
              Some(ModuleExportName::Str(s)) => s.value.as_str().unwrap_or_default(),
              None => named.local.sym.as_str(),
            };
            let Some(value) = namespace.member(name) else {
              continue;
            };
            (&named.local, value)
          }
          _ => continue,
        };
        readers.bindings.insert(id.to_id(), value);
      }
    }
    if readers
      .bindings
      .values()
      .any(|r| matches!(r, Reader::Gt | Reader::T | Reader::Hook | Reader::Msg))
    {
      module.visit_with(&mut readers);
    }
    readers
  }

  pub fn iter(&self) -> impl Iterator<Item = (&Id, &Reader)> {
    self.bindings.iter()
  }

  pub fn contains(&self, reader: Reader) -> bool {
    self.bindings.values().any(|r| *r == reader)
  }

  pub fn has_tags(&self, manifest: bool) -> bool {
    self
      .bindings
      .values()
      .any(|r| matches!(r, Reader::Hook | Reader::Gt) || manifest && *r == Reader::Msg)
  }

  pub fn get(&self, id: &Ident) -> Option<Reader> {
    self.bindings.get(&id.to_id()).copied()
  }

  pub fn resolve(&self, expr: &Expr) -> Option<Reader> {
    match unwrap_ts(expr) {
      Expr::Ident(id) => self.get(id),
      Expr::Member(m) => self
        .get(unwrap_ts(&m.obj).as_ident()?)?
        .member(m.prop.as_ident()?.sym.as_str()),
      _ => None,
    }
  }

  pub fn component(&self, name: &JSXElementName) -> Option<Reader> {
    match name {
      JSXElementName::Ident(id) if !id.sym.starts_with(|c: char| c.is_ascii_lowercase()) => {
        self.get(id)
      }
      JSXElementName::JSXMemberExpr(m) => {
        let JSXObject::Ident(obj) = &m.obj else {
          return None;
        };
        self.get(obj)?.member(m.prop.sym.as_str())
      }
      _ => None,
    }
  }

  pub fn is_translation(&self, element: &JSXElement, direct: bool) -> bool {
    if self.component(&element.opening.name) != Some(Reader::T) {
      return false;
    }
    // Only direct imports have the component information needed for nested JSX.
    direct
      || match element.children.as_slice() {
        [] | [JSXElementChild::JSXText(_)] => true,
        [JSXElementChild::JSXExprContainer(JSXExprContainer {
          expr: JSXExpr::Expr(e),
          ..
        })] => matches!(&**e, Expr::Lit(Lit::Str(_)) | Expr::Tpl(_)),
        _ => false,
      }
  }

  pub fn is_hook(&self, expr: &Expr) -> bool {
    let Some(call) = unwrap_ts(expr).as_call() else {
      return false;
    };
    call.args.is_empty()
      && call.callee.as_expr().and_then(|e| self.resolve(e)) == Some(Reader::Hook)
  }
}

impl Visit for Readers {
  fn visit_import_decl(&mut self, _: &ImportDecl) {}

  // A reference to React itself can escape, but reading a different property cannot replace the factory.
  fn visit_member_expr(&mut self, member: &MemberExpr) {
    if unwrap_ts(&member.obj)
      .as_ident()
      .and_then(|id| self.get(id))
      == Some(Reader::React)
    {
      let name = match &member.prop {
        MemberProp::Ident(key) => Some(key.sym.as_str()),
        MemberProp::Computed(key) => unwrap_ts(&key.expr)
          .as_lit()
          .and_then(Lit::as_str)
          .and_then(|s| s.value.as_str()),
        _ => None,
      };
      if name.is_some_and(|key| Reader::React.member(key).is_none()) {
        return;
      }
    }
    member.visit_children_with(self);
  }

  fn visit_ident(&mut self, id: &Ident) {
    if self.get(id) == Some(Reader::React) {
      self.bindings.remove(&id.to_id());
    }
  }

  fn visit_call_expr(&mut self, call: &CallExpr) {
    let factory = call.callee.as_expr().and_then(|e| self.resolve(e));
    self.has_clones |= factory == Some(Reader::CloneElement);
    if matches!(factory, Some(Reader::CreateElement | Reader::CloneElement)) {
      call.args.visit_with(self);
    } else {
      call.visit_children_with(self);
    }
  }

  fn visit_var_decl(&mut self, decl: &VarDecl) {
    if decl.kind != VarDeclKind::Const {
      return decl.visit_children_with(self);
    }
    for d in &decl.decls {
      let Some(init) = &d.init else { continue };
      let value = match unwrap_ts(init) {
        Expr::Arrow(a)
          if !a.is_async
            && a.params.is_empty()
            && a.body.as_expr().is_some_and(|e| self.is_hook(e)) =>
        {
          Reader::Hook
        }
        e => {
          let Some(r) = self.resolve(e) else { continue };
          r
        }
      };
      if !matches!(
        value,
        Reader::Gt
          | Reader::T
          | Reader::Hook
          | Reader::Msg
          | Reader::Helper(_)
          | Reader::CloneElement
          | Reader::DeriveComponent
      ) {
        continue;
      }
      match &d.name {
        Pat::Ident(id) => {
          self.bindings.insert(id.to_id(), value);
        }
        Pat::Object(pat) if value == Reader::Gt => {
          for prop in &pat.props {
            let (key, id) = match prop {
              ObjectPatProp::Assign(p) if p.value.is_none() => (&p.key.sym, &p.key),
              ObjectPatProp::KeyValue(p) => {
                let (Some(key), Some(id)) = (p.key.as_ident(), p.value.as_ident()) else {
                  continue;
                };
                (&key.sym, id)
              }
              _ => continue,
            };
            if let Some(reader) = value.member(key.as_str()) {
              self.bindings.insert(id.to_id(), reader);
            }
          }
        }
        _ => {}
      }
    }
    decl.visit_children_with(self);
  }
}
