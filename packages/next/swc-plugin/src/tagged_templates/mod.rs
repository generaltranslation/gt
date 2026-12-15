//! Hash templates after the JSX pass has seen the original tree.
pub(crate) mod message;

use crate::readers::{unwrap_ts, Reader, Readers, SOURCES};
use std::collections::{HashMap, HashSet};
use swc_core::{
  atoms::Atom,
  common::{util::take::Take, Mark, SyntaxContext, DUMMY_SP},
  ecma::{
    ast::*,
    visit::{Visit, VisitMut, VisitMutWith, VisitWith},
  },
};

pub(super) fn analyze(
  program: &Program,
  unresolved_mark: Mark,
  mark_translation_tags: bool,
) -> Bindings {
  let unresolved = SyntaxContext::empty().apply_mark(unresolved_mark);
  let readers = Readers::collect(program, unresolved);
  if !readers.has_tags(mark_translation_tags) && !readers.contains(Reader::Derive) {
    return Bindings {
      readers,
      mark_translation_tags,
      ..Default::default()
    };
  }
  let mut scan = Scan::default();
  for (id, reader) in readers.iter() {
    match reader {
      Reader::Gt => {
        scan.bindings.namespaces.insert(id.clone());
      }
      Reader::Derive => {
        scan.bindings.derived.insert(id.clone());
      }
      _ => {}
    }
  }
  scan.bindings.readers = readers;
  scan.bindings.unresolved = unresolved;
  program.visit_with(&mut scan);
  let mut bindings = scan.finish();
  bindings.mark_translation_tags = mark_translation_tags;
  bindings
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
pub(crate) struct Bindings {
  pub(crate) readers: Readers,
  pub(crate) clones: crate::elements::Clones,
  pub(crate) mark_translation_tags: bool,
  unresolved: SyntaxContext,
  tags: HashSet<Id>,
  fields: HashSet<(Id, Atom)>,
  primitives: HashSet<Id>,
  written_helpers: HashSet<Id>,
  namespace_write: bool,
  derived: HashSet<Id>,
  namespaces: HashSet<Id>,
}

// A named placeholder or formatting option may hide a derive call from the tree builder.
pub(crate) struct UsesDerive<'a> {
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

  fn visit_jsx_opening_element(&mut self, opening: &JSXOpeningElement) {
    self.found |= self.bindings.readers.component(&opening.name) == Some(Reader::DeriveComponent);
    opening.visit_children_with(self);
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

  pub(crate) fn uses_derive<'a>(&'a self, node: &impl VisitWith<UsesDerive<'a>>) -> bool {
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

  fn helper(&self, expr: &Expr) -> Option<&'static str> {
    if self.namespace_write
      || ident(expr).is_some_and(|id| self.written_helpers.contains(&id.to_id()))
    {
      return None;
    }
    match self.readers.resolve(expr) {
      Some(Reader::Helper(name)) => Some(name),
      _ => None,
    }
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
  hook_wrappers: HashSet<Id>,
  hook_results: Vec<(Id, Id)>,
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
  fn record_write(&mut self, target: Option<&Ident>) {
    let Some(id) = target else { return };
    match self.bindings.readers.get(id) {
      // A write through a namespace may also affect helpers captured through its aliases.
      Some(Reader::Gt) => self.bindings.namespace_write = true,
      Some(Reader::Helper(_)) => {
        self.bindings.written_helpers.insert(id.to_id());
      }
      _ => {}
    }
  }

  fn track_calls(&mut self, id: &Ident, body: &impl for<'a> VisitWith<UsesDerive<'a>>) {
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
    if self.bindings.readers.is_hook(expr) {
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
    if !self.opaque_calls {
      self.hook_wrappers.retain(immutable);
      for (result, callee) in self.hook_results {
        if self.hook_wrappers.contains(&callee) {
          self.bindings.tags.insert(result);
        }
      }
      for id in self.hook_wrappers {
        self.bindings.readers.add_hook(id);
      }
    }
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
  fn visit_pat(&mut self, pat: &Pat) {
    if let Pat::Expr(expr) = pat {
      self.record_write(unwrap_ts(expr).leftmost());
    }
    pat.visit_children_with(self);
  }
  fn visit_unary_expr(&mut self, expr: &UnaryExpr) {
    if expr.op == UnaryOp::Delete {
      self.record_write(unwrap_ts(&expr.arg).leftmost());
    }
    expr.visit_children_with(self);
  }
  fn visit_update_expr(&mut self, update: &UpdateExpr) {
    self.record_write(unwrap_ts(&update.arg).leftmost());
    if let Some(id) = ident(&update.arg) {
      *self.bound.entry(id.to_id()).or_default() += 1;
    }
    update.visit_children_with(self);
  }
  fn visit_fn_decl(&mut self, decl: &FnDecl) {
    *self.bound.entry(decl.ident.to_id()).or_default() += 1;
    let function = &decl.function;
    if function.params.is_empty()
      && !function.is_async
      && !function.is_generator
      && function
        .body
        .as_ref()
        .is_some_and(|body| self.bindings.readers.returns_hook(&body.stmts))
    {
      self.hook_wrappers.insert(decl.ident.to_id());
    }
    self.track_calls(&decl.ident, &*decl.function);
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
    self.record_write(
      assign
        .left
        .as_simple()
        .and_then(SimpleAssignTarget::leftmost),
    );
    if let Some(id) = assign.left.as_ident() {
      self.track_calls(id, &*assign.right);
    }
    assign.visit_children_with(self);
  }

  fn visit_var_decl(&mut self, decl: &VarDecl) {
    for d in &decl.decls {
      let Some(init) = &d.init else { continue };
      let value = unwrap_ts(init);
      match (&d.name, value) {
        (Pat::Ident(id), _) if !self.bindings.is_namespace(value) => {
          self.track_calls(&id.id, value)
        }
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
        Expr::Call(call) if call.args.is_empty() && !self.bindings.readers.is_hook(value) => {
          if let Some(receiver) = callee(call) {
            self.hook_results.push((id.to_id(), receiver.to_id()));
          }
        }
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
  fn visit_mut_expr(&mut self, expr: &mut Expr) {
    if self.mark_translation_tags {
      if let Expr::Call(call) = expr {
        if let Some(template) = message::literal_message(call, self) {
          *expr = Expr::TaggedTpl(template);
        }
      }
    }
    expr.visit_mut_children_with(self);
  }

  fn visit_mut_tagged_tpl(&mut self, template: &mut TaggedTpl) {
    if let Some((hash, is_msg)) = message::hash(template, self) {
      if !template.tag.unwrap_parens().is_call() || self.readers.is_hook(&template.tag) {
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
        if self.mark_translation_tags && !is_msg {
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
