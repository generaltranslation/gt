//! Hash useGT templates on the resolved program. The JSX pass must see the original tree.
mod message;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet};
use swc_core::{
  atoms::Atom,
  common::{util::take::Take, Mark, SyntaxContext, DUMMY_SP},
  ecma::{
    ast::*,
    visit::{Visit, VisitMut, VisitMutWith, VisitWith},
  },
};

const SOURCES: &[&str] = &[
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
const HELPERS: &[&str] = &[
  "useGT", "num", "date", "time", "plural", "ordinal", "select", "part", "n",
];

pub(super) fn inject(program: &mut Program, unresolved_mark: Mark, mark_translation_tags: bool) {
  let Program::Module(module) = &*program else {
    return;
  };
  let mut scan = Scan::default();
  for item in &module.body {
    let ModuleItem::ModuleDecl(ModuleDecl::Import(import)) = item else {
      continue;
    };
    if import.type_only
      || !import
        .src
        .value
        .as_str()
        .is_some_and(|s| SOURCES.contains(&s))
    {
      continue;
    }
    for spec in &import.specifiers {
      if let ImportSpecifier::Namespace(ns) = spec {
        scan.bindings.namespaces.insert(ns.local.to_id());
      }
      let ImportSpecifier::Named(named) = spec else {
        continue;
      };
      if named.is_type_only {
        continue;
      }
      let name = match &named.imported {
        Some(ModuleExportName::Ident(id)) => id.sym.as_str(),
        Some(ModuleExportName::Str(s)) => s.value.as_str().unwrap_or_default(),
        None => named.local.sym.as_str(),
      };
      if name == "derive" {
        scan.bindings.derived.insert(named.local.to_id());
      }
      if let Some(helper) = HELPERS.iter().find(|h| **h == name) {
        scan.bindings.imports.insert(named.local.to_id(), *helper);
      }
    }
  }
  if !scan.bindings.imports.values().any(|s| *s == "useGT") {
    return;
  }
  scan.bindings.unresolved = SyntaxContext::empty().apply_mark(unresolved_mark);
  program.visit_with(&mut scan);
  let mut bindings = scan.finish();
  if !bindings.tags.is_empty() {
    bindings.mark_translation_tags = mark_translation_tags;
    program.visit_mut_with(&mut bindings)
  }
}

fn unwrap_ts(expr: &Expr) -> &Expr {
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
fn ident(expr: &Expr) -> Option<&Ident> {
  unwrap_ts(expr).as_ident()
}
fn member(expr: &Expr) -> Option<(Id, Atom)> {
  let value = unwrap_ts(expr).as_member()?;
  Some((
    ident(&value.obj)?.to_id(),
    value.prop.as_ident()?.sym.clone(),
  ))
}

fn callee(call: &CallExpr) -> Option<&Ident> {
  ident(call.callee.as_expr()?)
}

#[derive(Default)]
struct Bindings {
  mark_translation_tags: bool,
  unresolved: SyntaxContext,
  imports: HashMap<Id, &'static str>,
  tags: HashSet<Id>,
  fields: HashSet<(Id, Atom)>,
  primitives: HashSet<Id>,
  derived: HashSet<Id>,
  namespaces: HashSet<Id>,
}

// A named placeholder or formatting option may hide a derive call from the tree builder.
struct UsesDerive<'a> {
  bindings: &'a Bindings,
  found: bool,
  calls: Option<(&'a mut HashMap<Id, Vec<Id>>, Id)>,
}

impl Visit for UsesDerive<'_> {
  fn visit_ident(&mut self, id: &Ident) {
    self.found |= self.bindings.derived.contains(&id.to_id());
  }

  fn visit_call_expr(&mut self, call: &CallExpr) {
    if let (Some((callers, caller)), Some(id)) = (&mut self.calls, callee(call)) {
      callers.entry(id.to_id()).or_default().push(caller.clone());
    }
    call.visit_children_with(self);
  }

  fn visit_member_expr(&mut self, expr: &MemberExpr) {
    if self.bindings.is_namespace(&expr.obj) {
      self.found |= match &expr.prop {
        MemberProp::Ident(prop) => prop.sym == "derive",
        MemberProp::Computed(key) => match unwrap_ts(&key.expr) {
          Expr::Lit(Lit::Str(s)) => s.value == "derive",
          _ => true,
        },
        _ => false,
      };
    }
    expr.visit_children_with(self);
  }
}

impl Bindings {
  fn is_namespace(&self, expr: &Expr) -> bool {
    match unwrap_ts(expr) {
      Expr::Ident(id) => self.namespaces.contains(&id.to_id()),
      Expr::Call(call)
        if callee(call).is_some_and(|id| id.sym == "require" && id.ctxt == self.unresolved) =>
      {
        let [arg] = call.args.as_slice() else {
          return false;
        };
        arg
          .expr
          .as_lit()
          .and_then(Lit::as_str)
          .and_then(|s| s.value.as_str())
          .is_some_and(|s| SOURCES.contains(&s))
      }
      _ => false,
    }
  }

  fn uses_derive<'a>(&'a self, node: &impl VisitWith<UsesDerive<'a>>) -> bool {
    let mut check = UsesDerive {
      bindings: self,
      found: false,
      calls: None,
    };
    node.visit_with(&mut check);
    check.found
  }

  fn track_value(&mut self, pat: &Pat, value: &Expr) {
    let namespace = self.is_namespace(value);
    match pat {
      Pat::Ident(id) if namespace => {
        self.namespaces.insert(id.to_id());
      }
      Pat::Ident(id) if self.uses_derive(value) => {
        self.derived.insert(id.to_id());
      }
      Pat::Object(obj) if namespace || self.uses_derive(value) => {
        for prop in &obj.props {
          let (key, binding) = match prop {
            ObjectPatProp::Assign(p) => (p.key.sym.as_str(), &p.key),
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
          if !namespace || key == "derive" {
            self.derived.insert(binding.to_id());
          }
        }
      }
      _ => {}
    }
  }

  fn helper(&self, id: &Ident) -> Option<&'static str> {
    self.imports.get(&id.to_id()).copied()
  }
  fn is_hook(&self, expr: &Expr) -> bool {
    let Expr::Call(call) = unwrap_ts(expr) else {
      return false;
    };
    call.args.is_empty() && callee(call).and_then(|id| self.helper(id)) == Some("useGT")
  }
  fn is_tag(&self, expr: &Expr) -> bool {
    ident(expr).is_some_and(|id| self.tags.contains(&id.to_id()))
      || member(expr).is_some_and(|key| self.fields.contains(&key))
  }

  fn primitive(&self, expr: &Expr) -> bool {
    match unwrap_ts(expr) {
      Expr::Lit(lit) => !matches!(lit, Lit::Regex(_)),
      Expr::Tpl(_) | Expr::Unary(_) | Expr::Update(_) => true,
      Expr::Bin(bin) => match bin.op {
        BinaryOp::LogicalAnd | BinaryOp::LogicalOr | BinaryOp::NullishCoalescing => {
          self.primitive(&bin.left) && self.primitive(&bin.right)
        }
        _ => true,
      },
      Expr::New(new) => {
        ident(&new.callee).is_some_and(|id| id.sym == "Date" && id.ctxt == self.unresolved)
      }
      Expr::Cond(cond) => self.primitive(&cond.cons) && self.primitive(&cond.alt),
      Expr::Seq(seq) => seq.exprs.last().is_some_and(|e| self.primitive(e)),
      Expr::Assign(assign) => match assign.op {
        AssignOp::AndAssign | AssignOp::OrAssign | AssignOp::NullishAssign => false,
        AssignOp::Assign => self.primitive(&assign.right),
        _ => true,
      },
      Expr::Ident(id) => {
        (id.sym == "undefined" && id.ctxt == self.unresolved)
          || self.primitives.contains(&id.to_id())
      }
      _ => false,
    }
  }
}

#[derive(Default)]
struct Scan {
  bindings: Bindings,
  bound: HashMap<Id, usize>,
  references: HashMap<Id, usize>,
  aliases: Vec<(Id, Id)>,
  callers: HashMap<Id, Vec<Id>>,
  primitive_candidates: Vec<Id>,
  functions: HashMap<Id, Vec<(Id, Slot)>>,
  field_tags: HashMap<Id, Vec<Atom>>,
  calls: HashMap<Id, Vec<Arguments>>,
  escaped: HashSet<Id>,
  opaque_calls: bool,
}

type Slot = (usize, Option<Atom>);
type Arguments = HashMap<Slot, Source>;
enum Source {
  Hook,
  Derived,
  Local(Id),
}

impl Scan {
  fn track_function(&mut self, id: &Ident, body: &impl for<'a> VisitWith<UsesDerive<'a>>) {
    let mut check = UsesDerive {
      bindings: &self.bindings,
      found: false,
      calls: Some((&mut self.callers, id.to_id())),
    };
    body.visit_with(&mut check);
    if check.found {
      self.bindings.derived.insert(id.to_id());
    }
  }

  fn source(&self, expr: &Expr) -> Option<Source> {
    if self.bindings.is_hook(expr) {
      return Some(Source::Hook);
    }
    if let Some(id) = ident(expr) {
      return Some(Source::Local(id.to_id()));
    }
    self.bindings.uses_derive(expr).then_some(Source::Derived)
  }
  fn parameter<'a>(&mut self, function: &Ident, params: impl Iterator<Item = &'a Pat>) {
    let mut params = params.peekable();
    params.next_if(|p| p.as_ident().is_some_and(|id| id.sym == "this"));
    let mut slots = Vec::new();
    for (index, pat) in params.enumerate() {
      match pat {
        Pat::Ident(id) => slots.push((id.to_id(), (index, None))),
        Pat::Object(obj) => {
          for prop in &obj.props {
            match prop {
              ObjectPatProp::Assign(p) => {
                slots.push((p.key.to_id(), (index, Some(p.key.id.sym.clone()))))
              }
              ObjectPatProp::KeyValue(p) => {
                if let (PropName::Ident(key), Pat::Ident(id)) = (&p.key, &*p.value) {
                  slots.push((id.to_id(), (index, Some(key.sym.clone()))))
                }
              }
              _ => {}
            }
          }
        }
        _ => {}
      }
    }
    self.functions.insert(function.to_id(), slots);
  }

  // The JSX of a direct return may nest under intrinsic elements or fragments.
  // An element handed to arbitrary JS could have its props replaced by cloneElement.
  fn returned(&mut self, expr: &Expr) {
    match unwrap_ts(expr) {
      Expr::JSXElement(element) => self.element(element),
      Expr::JSXFragment(fragment) => self.children(&fragment.children),
      _ => {}
    }
  }

  fn children(&mut self, children: &[JSXElementChild]) {
    for child in children {
      match child {
        JSXElementChild::JSXElement(el) => self.element(el),
        JSXElementChild::JSXFragment(fragment) => self.children(&fragment.children),
        JSXElementChild::JSXExprContainer(container) => {
          if let JSXExpr::Expr(expr) = &container.expr {
            self.returned(expr)
          }
        }
        _ => {}
      }
    }
  }

  fn element(&mut self, el: &JSXElement) {
    let JSXElementName::Ident(id) = &el.opening.name else {
      return;
    };
    if id.sym.starts_with(|c: char| c.is_ascii_lowercase()) {
      return self.children(&el.children);
    }
    let mut args = Arguments::new();
    for attr in &el.opening.attrs {
      let JSXAttrOrSpread::JSXAttr(attr) = attr else {
        return;
      };
      let JSXAttrName::Ident(key) = &attr.name else {
        continue;
      };
      if matches!(key.sym.as_str(), "key" | "ref")
        || (key.sym == "children" && !el.children.is_empty())
      {
        continue;
      }
      let slot = (0, Some(key.sym.clone()));
      args.remove(&slot);
      if let Some(JSXAttrValue::JSXExprContainer(JSXExprContainer {
        expr: JSXExpr::Expr(value),
        ..
      })) = &attr.value
      {
        if let Some(source) = self.source(value) {
          args.insert(slot, source);
        }
      }
    }
    self.calls.entry(id.to_id()).or_default().push(args);
  }

  fn finish(mut self) -> Bindings {
    let immutable = |id: &Id| self.bound.get(id) == Some(&1);
    self.bindings.tags.retain(immutable);
    self
      .bindings
      .primitives
      .extend(self.primitive_candidates.into_iter().filter(immutable));
    if self.opaque_calls {
      self.bindings.primitives.clear();
    }
    let mut required = HashMap::new();
    let mut readers: HashMap<Id, Vec<Id>> = HashMap::new();
    for (alias, source) in self.aliases {
      if immutable(&alias) {
        required.insert(alias.clone(), 1);
        readers.entry(source).or_default().push(alias);
      }
    }
    let mut fields = Vec::new();
    for (name, parameters) in self.functions {
      let Some(calls) = self.calls.get(&name) else {
        continue;
      };
      if self.opaque_calls
        || self.escaped.contains(&name)
        || self.references.get(&name) != Some(&(calls.len() + 1))
      {
        continue;
      }
      for (id, slot) in parameters {
        if !immutable(&id) {
          continue;
        }
        // A props object may be mutated or passed elsewhere. Only a binding used
        // exclusively as a template receiver has known contents at every read.
        if let Some(keys) = self.field_tags.remove(&id) {
          if slot.1.is_none() && self.references.get(&id) == Some(&(keys.len() + 1)) {
            for key in keys {
              fields.push((id.clone(), key, slot.0, calls));
            }
          }
        }
        if calls
          .iter()
          .any(|args| matches!(args.get(&slot), Some(Source::Derived)))
        {
          self.bindings.derived.insert(id);
          continue;
        }
        if calls.iter().any(|args| !args.contains_key(&slot)) {
          continue;
        }
        let mut count = 0;
        for args in calls {
          if let Some(Source::Local(source)) = args.get(&slot) {
            readers.entry(source.clone()).or_default().push(id.clone());
            count += 1;
          }
        }
        if count == 0 {
          self.bindings.tags.insert(id);
        } else {
          required.insert(id, count);
        }
      }
    }
    // One derived input is enough to rule out hashing, even through a chain of local helpers.
    let mut dynamic: Vec<_> = self.bindings.derived.iter().cloned().collect();
    while let Some(id) = dynamic.pop() {
      for reader in readers
        .get(&id)
        .into_iter()
        .chain(self.callers.get(&id))
        .flatten()
      {
        if self.bindings.derived.insert(reader.clone()) {
          dynamic.push(reader.clone());
        }
      }
    }
    // A helper parameter becomes a tag only after every call site supplied one.
    let mut work: Vec<_> = self.bindings.tags.iter().cloned().collect();
    while let Some(id) = work.pop() {
      for reader in readers.get(&id).into_iter().flatten() {
        if let Some(count) = required.get_mut(reader) {
          *count -= 1;
          if *count == 0 && self.bindings.tags.insert(reader.clone()) {
            work.push(reader.clone());
          }
        }
      }
    }
    for (id, key, index, calls) in fields {
      let slot = (index, Some(key.clone()));
      if calls.iter().all(|args| match args.get(&slot) {
        Some(Source::Local(source)) => self.bindings.tags.contains(source),
        Some(Source::Hook) => true,
        Some(Source::Derived) | None => false,
      }) {
        self.bindings.fields.insert((id, key));
      }
    }
    self.bindings
  }
}

impl Visit for Scan {
  fn visit_tagged_tpl(&mut self, tag: &TaggedTpl) {
    let callee = match unwrap_ts(&tag.tag) {
      Expr::Call(call) => call.callee.as_expr().map(|expr| &**expr),
      expr => Some(expr),
    };
    if let Some((id, key)) = callee.and_then(member) {
      self.field_tags.entry(id).or_default().push(key);
    }
    tag.visit_children_with(self);
  }
  // The opening tag already counts this use.
  fn visit_jsx_closing_element(&mut self, _: &JSXClosingElement) {}

  fn visit_ident(&mut self, id: &Ident) {
    *self.references.entry(id.to_id()).or_default() += 1;
    self.opaque_calls |=
      matches!(id.sym.as_str(), "eval" | "arguments") && id.ctxt == self.bindings.unresolved;
  }
  fn visit_binding_ident(&mut self, id: &BindingIdent) {
    *self.bound.entry(id.to_id()).or_default() += 1;
    id.visit_children_with(self);
  }
  fn visit_update_expr(&mut self, update: &UpdateExpr) {
    if let Some(id) = ident(&update.arg) {
      *self.bound.entry(id.to_id()).or_default() += 1;
    }
    update.visit_children_with(self);
  }
  fn visit_fn_decl(&mut self, decl: &FnDecl) {
    *self.bound.entry(decl.ident.to_id()).or_default() += 1;
    self.track_function(&decl.ident, &*decl.function);
    self.parameter(&decl.ident, decl.function.params.iter().map(|p| &p.pat));
    decl.visit_children_with(self);
  }
  fn visit_export_decl(&mut self, export: &ExportDecl) {
    match &export.decl {
      Decl::Fn(f) => {
        self.escaped.insert(f.ident.to_id());
      }
      Decl::Var(v) => {
        for d in &v.decls {
          if let Pat::Ident(id) = &d.name {
            self.escaped.insert(id.to_id());
          }
        }
      }
      _ => {}
    }
    export.visit_children_with(self);
  }
  fn visit_return_stmt(&mut self, ret: &ReturnStmt) {
    if let Some(arg) = &ret.arg {
      self.returned(arg)
    }
    ret.visit_children_with(self);
  }
  fn visit_arrow_expr(&mut self, arrow: &ArrowExpr) {
    if let Some(expr) = arrow.body.as_expr() {
      self.returned(expr)
    }
    arrow.visit_children_with(self);
  }
  fn visit_call_expr(&mut self, call: &CallExpr) {
    if let Some(id) = callee(call) {
      let mut args = Arguments::new();
      for (index, arg) in call
        .args
        .iter()
        .take_while(|a| a.spread.is_none())
        .enumerate()
      {
        if let Some(source) = self.source(&arg.expr) {
          args.insert((index, None), source);
        }
        if let Expr::Object(obj) = unwrap_ts(&arg.expr) {
          for p in &obj.props {
            let Some(prop) = p.as_prop() else {
              args.clear();
              break;
            };
            let (key, value) = match &**prop {
              Prop::Shorthand(key) => (key.sym.clone(), Some(Source::Local(key.to_id()))),
              Prop::KeyValue(kv) => {
                let Some(key) = kv.key.as_ident() else {
                  args.clear();
                  break;
                };
                (key.sym.clone(), self.source(&kv.value))
              }
              _ => {
                args.clear();
                break;
              }
            };
            args.remove(&(index, Some(key.clone())));
            if let Some(source) = value {
              args.insert((index, Some(key)), source);
            }
          }
        }
      }
      self.calls.entry(id.to_id()).or_default().push(args);
    }
    call.visit_children_with(self);
  }
  fn visit_assign_expr(&mut self, assign: &AssignExpr) {
    if let Some(id) = assign.left.as_ident() {
      if self.bindings.uses_derive(&*assign.right) {
        self.bindings.derived.insert(id.to_id());
      }
    }
    assign.visit_children_with(self);
  }

  fn visit_var_decl(&mut self, decl: &VarDecl) {
    for d in &decl.decls {
      let Some(init) = &d.init else { continue };
      let value = unwrap_ts(init);
      match (&d.name, value) {
        (Pat::Ident(id), Expr::Arrow(_) | Expr::Fn(_)) => self.track_function(&id.id, value),
        _ => self.bindings.track_value(&d.name, value),
      }
      let Pat::Ident(id) = &d.name else { continue };
      // Only const values are safe inputs to another initializer before all writes are known.
      if self.bindings.primitive(value) {
        if decl.kind == VarDeclKind::Const {
          self.bindings.primitives.insert(id.to_id());
        } else {
          self.primitive_candidates.push(id.to_id());
        }
      }
      if decl.kind != VarDeclKind::Const {
        continue;
      }
      let value = value.as_await_expr().map_or(value, |a| unwrap_ts(&a.arg));
      match value {
        Expr::Arrow(arrow) => self.parameter(&id.id, arrow.params.iter()),
        Expr::Fn(f) if f.ident.is_none() => {
          self.parameter(&id.id, f.function.params.iter().map(|p| &p.pat))
        }
        _ => match self.source(value) {
          Some(Source::Hook) => {
            self.bindings.tags.insert(id.to_id());
          }
          Some(Source::Local(alias)) => self.aliases.push((id.to_id(), alias)),
          _ => {}
        },
      }
    }
    decl.visit_children_with(self);
  }
}

impl VisitMut for Bindings {
  fn visit_mut_tagged_tpl(&mut self, template: &mut TaggedTpl) {
    if let Some(hash) = message::hash(template, self) {
      if !template.tag.unwrap_parens().is_call() {
        *template.tag = Expr::Call(CallExpr {
          callee: Callee::Expr(template.tag.take()),
          args: vec![Expr::Object(ObjectLit::dummy()).into()],
          ..Default::default()
        });
      }
      if let Some(Expr::Object(options)) = template
        .tag
        .unwrap_parens_mut()
        .as_mut_call()
        .map(|call| call.args[0].expr.unwrap_parens_mut())
      {
        options
          .props
          .push(PropOrSpread::Prop(Box::new(Prop::KeyValue(KeyValueProp {
            key: PropName::Ident(IdentName::new("$_hash".into(), DUMMY_SP)),
            value: Box::new(Expr::Lit(Lit::Str(hash.into()))),
          }))));
        if self.mark_translation_tags {
          // Keep the tag kind beside its hash when minification erases the binding.
          options
            .props
            .push(PropOrSpread::Prop(Box::new(Prop::KeyValue(KeyValueProp {
              key: PropName::Ident(IdentName::new("$_t".into(), DUMMY_SP)),
              value: Box::new(Expr::Lit(Lit::Num(1.0.into()))),
            }))));
        }
      }
    }
    template.visit_mut_children_with(self)
  }
}
