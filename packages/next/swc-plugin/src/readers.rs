//! Positive identification uses SWC's resolved IDs, including the syntax context of a shadowed name.

use std::collections::HashMap;
use swc_core::common::SyntaxContext;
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

pub(crate) const VARIABLES: &[&str] = &["Var", "Num", "N", "Currency", "DateTime", "RelativeTime"];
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
  Variable(&'static str),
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
      (Self::Gt, name) => VARIABLES
        .iter()
        .find(|v| **v == name)
        .copied()
        .map(Self::Variable)
        .or_else(|| {
          HELPERS
            .iter()
            .find(|h| **h == name)
            .copied()
            .map(Self::Helper)
        }),
      (Self::React, "createElement") => Some(Self::CreateElement),
      (Self::React, "cloneElement") => Some(Self::CloneElement),
      (Self::Runtime, "jsx" | "jsxs") => Some(Self::Jsx),
      _ => None,
    }
  }
}

// CommonJS exports can be replaced through any reference to the same module.
struct CommonJs {
  bindings: HashMap<Id, Reader>,
  unresolved: SyntaxContext,
  seen_gt: bool,
  seen_runtime: bool,
}

impl CommonJs {
  fn namespace(&self, call: &CallExpr) -> Option<Reader> {
    let require = call.callee.as_expr()?.as_ident()?;
    if require.sym != "require" || require.ctxt != self.unresolved {
      return None;
    }
    let [arg] = call.args.as_slice() else {
      return None;
    };
    if arg.spread.is_some() {
      return None;
    }
    match arg.expr.as_lit()?.as_str()?.value.as_str()? {
      "react/jsx-runtime" => Some(Reader::Runtime),
      src if SOURCES.contains(&src) => Some(Reader::Gt),
      _ => None,
    }
  }

  fn collect(&mut self, stmt: &Stmt) {
    let Stmt::Decl(Decl::Var(decl)) = stmt else {
      return;
    };
    if decl.kind != VarDeclKind::Const {
      return;
    }
    for d in &decl.decls {
      let (Pat::Ident(id), Some(Expr::Call(call))) = (&d.name, d.init.as_deref()) else {
        continue;
      };
      if let Some(namespace) = self.namespace(call) {
        self.bindings.insert(id.to_id(), namespace);
      }
    }
  }

  fn write(&mut self, expr: &Expr) {
    if let Some(id) = unwrap_ts(expr).leftmost() {
      self.bindings.remove(&id.to_id());
    }
  }
}

impl Visit for CommonJs {
  fn visit_call_expr(&mut self, call: &CallExpr) {
    if let Some(namespace) = self.namespace(call) {
      let seen = if namespace == Reader::Gt {
        &mut self.seen_gt
      } else {
        &mut self.seen_runtime
      };
      if *seen {
        self.bindings.retain(|_, reader| *reader != namespace);
      }
      *seen = true;
    }
    call.visit_children_with(self);
  }

  fn visit_var_declarator(&mut self, decl: &VarDeclarator) {
    if !decl
      .name
      .as_ident()
      .is_some_and(|id| self.bindings.contains_key(&id.to_id()))
    {
      decl.name.visit_with(self);
    }
    decl.init.visit_with(self);
  }

  fn visit_ident(&mut self, id: &Ident) {
    self.bindings.remove(&id.to_id());
  }

  fn visit_member_expr(&mut self, member: &MemberExpr) {
    if !member.obj.is_ident() || !member.prop.is_ident() {
      member.visit_children_with(self);
    }
  }

  fn visit_assign_expr(&mut self, assign: &AssignExpr) {
    if let Some(id) = assign
      .left
      .as_simple()
      .and_then(SimpleAssignTarget::leftmost)
    {
      self.bindings.remove(&id.to_id());
    }
    assign.visit_children_with(self);
  }

  fn visit_pat(&mut self, pat: &Pat) {
    if let Pat::Expr(e) = pat {
      self.write(e);
    }
    pat.visit_children_with(self);
  }

  fn visit_unary_expr(&mut self, expr: &UnaryExpr) {
    if expr.op == UnaryOp::Delete {
      self.write(&expr.arg);
    }
    expr.visit_children_with(self);
  }

  fn visit_update_expr(&mut self, expr: &UpdateExpr) {
    self.write(&expr.arg);
    expr.visit_children_with(self);
  }
}

#[derive(Default)]
pub(crate) struct Readers {
  bindings: HashMap<Id, Reader>,
  pub has_clones: bool,
}

impl Readers {
  pub fn collect(program: &Program, unresolved: SyntaxContext) -> Self {
    let mut readers = Self::default();
    let mut common = CommonJs {
      bindings: HashMap::new(),
      unresolved,
      seen_gt: false,
      seen_runtime: false,
    };
    let items = match program {
      Program::Module(module) => module.body.as_slice(),
      Program::Script(script) => {
        for stmt in &script.body {
          common.collect(stmt);
        }
        &[]
      }
    };
    for item in items {
      if let ModuleItem::Stmt(stmt) = item {
        common.collect(stmt);
        continue;
      }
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
    if !common.bindings.is_empty() {
      program.visit_with(&mut common);
      readers.bindings.extend(common.bindings);
    }
    if readers
      .bindings
      .values()
      .any(|r| matches!(r, Reader::Gt | Reader::T | Reader::Hook | Reader::Msg))
    {
      program.visit_with(&mut readers);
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
      Expr::Seq(seq) => {
        let [zero, target] = seq.exprs.as_slice() else {
          return None;
        };
        if zero.as_lit()?.as_num()?.value != 0.0 || !target.is_member() {
          return None;
        }
        self.resolve(target)
      }
      Expr::Member(m) => {
        let namespace = self.get(unwrap_ts(&m.obj).as_ident()?)?;
        let name = match &m.prop {
          MemberProp::Ident(key) => key.sym.as_str(),
          MemberProp::Computed(key) if namespace == Reader::Gt => {
            unwrap_ts(&key.expr).as_lit()?.as_str()?.value.as_str()?
          }
          _ => return None,
        };
        namespace.member(name)
      }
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

  pub fn add_hook(&mut self, id: Id) {
    self.bindings.insert(id, Reader::Hook);
  }

  pub fn returns_hook(&self, stmts: &[Stmt]) -> bool {
    matches!(stmts, [Stmt::Return(ReturnStmt { arg: Some(expr), .. })] if self.is_hook(expr))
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
            && match &*a.body {
              #[cfg(feature = "swc-current")]
              ArrowFunctionBody::FunctionBody(body) => self.returns_hook(&body.stmts),
              #[cfg(feature = "swc-legacy")]
              BlockStmtOrExpr::BlockStmt(body) => self.returns_hook(&body.stmts),
              _ => a.body.as_expr().is_some_and(|e| self.is_hook(e)),
            } =>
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
          | Reader::Variable(_)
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
              ObjectPatProp::Assign(p) if p.value.is_none() => (p.key.sym.as_str(), &p.key),
              ObjectPatProp::KeyValue(p) => {
                let Some(id) = p.value.as_ident() else {
                  continue;
                };
                let key = match &p.key {
                  PropName::Ident(key) => key.sym.as_str(),
                  PropName::Str(key) => key.value.as_str().unwrap_or_default(),
                  _ => continue,
                };
                (key, id)
              }
              _ => continue,
            };
            if let Some(reader) = value.member(key) {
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
