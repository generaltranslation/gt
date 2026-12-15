//! JSX and React factories share the same static props and persisted JSX hash.
use crate::{
  ast::build_sanitized_text_content,
  hash::{JsxHasher, SanitizedChild, SanitizedChildren, SanitizedData},
  readers::{unwrap_ts, Reader},
  tagged_templates::{message::static_text, Bindings},
};
use std::collections::{HashMap, HashSet};
use swc_core::{
  common::{Span, DUMMY_SP},
  ecma::{
    ast::*,
    visit::{Visit, VisitWith},
  },
};

#[derive(Clone, Default)]
pub(crate) struct Props {
  children: Option<String>,
  context: Option<String>,
  max_chars: Option<i32>,
  review: Option<bool>,
}

impl Props {
  fn set(&mut self, key: &str, value: &Expr) -> Option<()> {
    match key {
      "children" if self.children.is_none() => self.children = Some(static_text(value)?),
      "context" if self.context.is_none() => self.context = Some(static_text(value)?),
      "maxChars" if self.max_chars.is_none() => {
        let value = match unwrap_ts(value) {
          Expr::Unary(u) if matches!(u.op, UnaryOp::Minus | UnaryOp::Plus) => &*u.arg,
          e => e,
        };
        let n = value.as_lit()?.as_num()?.value.abs();
        if n.fract() != 0. || n > i32::MAX as f64 {
          return None;
        }
        self.max_chars = Some(n as i32);
      }
      "requiresReview" if self.review.is_none() => {
        self.review = Some(unwrap_ts(value).as_lit()?.as_bool()?.value)
      }
      "children" | "context" | "maxChars" | "requiresReview" | "_hash" | "__proto__" => {
        return None
      }
      _ => {}
    }
    Some(())
  }

  pub fn jsx(element: &JSXElement) -> Option<Self> {
    let mut props = Self::default();
    for attr in &element.opening.attrs {
      let JSXAttrOrSpread::JSXAttr(attr) = attr else {
        return None;
      };
      let JSXAttrName::Ident(key) = &attr.name else {
        return None;
      };
      let key = key.sym.as_str();
      match &attr.value {
        Some(JSXAttrValue::Str(s)) => props.set(key, &Expr::Lit(Lit::Str(s.clone())))?,
        Some(JSXAttrValue::JSXExprContainer(JSXExprContainer {
          expr: JSXExpr::Expr(e),
          ..
        })) => props.set(key, e)?,
        None => props.set(key, &Expr::Lit(Lit::Bool(true.into())))?,
        _ => return None,
      }
    }
    if props.children.is_some() && !element.children.is_empty() {
      return None;
    }
    Some(props)
  }

  pub fn hash(self, children: Option<SanitizedChildren>) -> Option<(String, String)> {
    let source = match self.children {
      Some(text) => SanitizedChildren::Single(Box::new(SanitizedChild::Text(text))),
      None => children?,
    };
    if JsxHasher::contains_static(&source) {
      return None;
    }
    let data = SanitizedData {
      source: Some(Box::new(source)),
      context: self.context.filter(|s| !s.is_empty()),
      max_chars: self.max_chars,
      requires_review: self.review.filter(|r| *r),
      data_format: Some("JSX".into()),
    };
    let json = JsxHasher::stable_stringify(&data).ok()?;
    Some((JsxHasher::hash_string(&json), json))
  }
}

fn call_props(bindings: &Bindings, call: &CallExpr, factory: Reader) -> Option<Props> {
  let readers = &bindings.readers;
  let [component, options, rest @ ..] = call.args.as_slice() else {
    return None;
  };
  if component.spread.is_some()
    || options.spread.is_some()
    || (factory != Reader::CloneElement && readers.resolve(&component.expr) != Some(Reader::T))
  {
    return None;
  }
  if bindings.uses_derive(&*options.expr) {
    return None;
  }
  let mut props = Props::default();

  match (factory, rest) {
    (Reader::CreateElement | Reader::CloneElement, [child]) if child.spread.is_none() => {
      props.set("children", &child.expr)?
    }
    (Reader::CreateElement | Reader::CloneElement, [])
    | (Reader::Jsx, [] | [ExprOrSpread { spread: None, .. }]) => {}
    _ => return None,
  }
  match options.expr.unwrap_parens() {
    Expr::Lit(Lit::Null(_)) if factory != Reader::Jsx => {}
    Expr::Object(obj) => {
      for p in &obj.props {
        let kv = p.as_prop()?.as_key_value()?;
        let key = match &kv.key {
          PropName::Ident(id) => id.sym.as_str(),
          PropName::Str(s) => s.value.as_str()?,
          _ => return None,
        };
        props.set(key, &kv.value)?;
      }
    }
    _ => return None,
  };
  Some(props)
}

// React copies every original prop, including _hash, before applying the overrides.
#[derive(Default)]
pub(crate) struct Clones {
  hashes: HashMap<Span, String>,
  clear: HashSet<Span>,
  pub(crate) skip: HashSet<Span>,
}

impl Clones {
  pub fn collect(program: &Program, bindings: &Bindings) -> Self {
    if !bindings.readers.has_clones {
      return Self::default();
    }
    let mut scan = CloneScan {
      bindings,
      aliases: HashMap::new(),
      mutable: HashMap::new(),
      sources: HashMap::new(),
      clones: Vec::new(),
      clearable: HashSet::new(),
    };
    program.visit_with(&mut scan);
    scan.finish()
  }
}

enum Target {
  Local(Id),
  Element(Span),
}

struct CloneScan<'a> {
  bindings: &'a Bindings,
  aliases: HashMap<Id, Span>,
  mutable: HashMap<Id, Vec<Span>>,
  sources: HashMap<Span, Props>,
  clones: Vec<(Span, Target, Option<Props>)>,
  clearable: HashSet<Span>,
}

impl CloneScan<'_> {
  fn target(expr: &Expr) -> Option<Target> {
    match unwrap_ts(expr) {
      Expr::Ident(id) => Some(Target::Local(id.to_id())),
      Expr::Call(call) => Some(Target::Element(call.span)),
      Expr::JSXElement(el) => Some(Target::Element(el.span)),
      _ => None,
    }
  }

  fn bind(&mut self, id: Id, expr: &Expr, immutable: bool) {
    let source = match Self::target(expr) {
      Some(Target::Element(span)) => span,
      Some(Target::Local(local)) => {
        let Some(span) = self.aliases.get(&local) else {
          if let Some(candidates) = self.mutable.get(&local) {
            self.mutable.insert(id, candidates.clone());
          }
          return;
        };
        *span
      }
      None => return,
    };
    if immutable {
      self.aliases.insert(id, source);
    } else {
      self.mutable.entry(id).or_default().push(source);
    }
  }

  fn can_clear(&self, call: &CallExpr) -> bool {
    if call.args.iter().any(|arg| arg.spread.is_some()) || self.bindings.uses_derive(call) {
      return false;
    }
    let Some(options) = call.args.get(1) else {
      return false;
    };
    match options.expr.unwrap_parens() {
      Expr::Lit(Lit::Null(_)) => true,
      Expr::Object(obj) => obj.props.iter().all(|prop| {
        let Some(kv) = prop.as_prop().and_then(|p| p.as_key_value()) else {
          return false;
        };
        matches!(&kv.key, PropName::Ident(id) if id.sym != "_hash" && id.sym != "__proto__")
      }),
      _ => false,
    }
  }

  fn finish(mut self) -> Clones {
    let mut result = Clones::default();
    let mut parents = HashMap::new();
    // Resolve after collection because a function can refer to a later declaration.
    for (span, target, overrides) in self.clones {
      let source = match target {
        Target::Element(span) => span,
        Target::Local(id) => {
          let Some(source) = self.aliases.get(&id) else {
            if let Some(candidates) = self.mutable.get(&id) {
              result.skip.extend(candidates);
            }
            continue;
          };
          *source
        }
      };
      let Some(original) = self.sources.get(&source) else {
        result.skip.insert(source);
        continue;
      };
      if let Some(mut props) = overrides {
        if props.children.is_none()
          && props.context.is_none()
          && props.max_chars.is_none()
          && props.review.is_none()
        {
          self.sources.insert(span, original.clone());
          parents.insert(span, source);
          continue;
        }
        props.children = props.children.or_else(|| original.children.clone());
        props.context = props.context.or_else(|| original.context.clone());
        props.max_chars = props.max_chars.or(original.max_chars);
        props.review = props.review.or(original.review);
        if let Some((hash, _)) = props.clone().hash(None) {
          result.hashes.insert(span, hash);
          self.sources.insert(span, props);
          parents.insert(span, source);
          continue;
        }
      }
      if original.children.is_some() && self.clearable.contains(&span) {
        result.clear.insert(span);
      } else {
        result.skip.insert(source);
      }
    }
    // An unsupported override must not inherit a fixed hash from any earlier clone.
    let mut skipped: Vec<_> = result.skip.iter().copied().collect();
    while let Some(span) = skipped.pop() {
      if let Some(parent) = parents.get(&span) {
        if result.skip.insert(*parent) {
          skipped.push(*parent);
        }
      }
    }
    result
  }
}

impl Visit for CloneScan<'_> {
  fn visit_var_decl(&mut self, decl: &VarDecl) {
    for d in &decl.decls {
      d.visit_children_with(self);
      if let (Pat::Ident(id), Some(init)) = (&d.name, &d.init) {
        self.bind(id.to_id(), init, decl.kind == VarDeclKind::Const);
      }
    }
  }

  fn visit_assign_expr(&mut self, assign: &AssignExpr) {
    if let Some(id) = assign.left.as_ident() {
      self.bind(id.to_id(), &assign.right, false);
    }
    assign.visit_children_with(self);
  }

  fn visit_call_expr(&mut self, call: &CallExpr) {
    call.visit_children_with(self);
    match call
      .callee
      .as_expr()
      .and_then(|e| self.bindings.readers.resolve(e))
    {
      Some(Reader::CloneElement) => {
        if let Some(target) = call.args.first().and_then(|arg| Self::target(&arg.expr)) {
          let overrides = if call.args.len() == 1 && call.args[0].spread.is_none() {
            Some(Props::default())
          } else {
            call_props(self.bindings, call, Reader::CloneElement)
          };
          if self.bindings.mark_translation_tags
            && overrides.is_none()
            && matches!(target, Target::Local(_))
            && self.can_clear(call)
          {
            self.clearable.insert(call.span);
          }
          self.clones.push((call.span, target, overrides));
        }
      }
      Some(factory @ (Reader::CreateElement | Reader::Jsx)) => {
        if let Some(props) = call_props(self.bindings, call, factory) {
          self.sources.insert(call.span, props);
        }
      }
      _ => {}
    }
  }

  fn visit_jsx_element(&mut self, el: &JSXElement) {
    if self.bindings.readers.component(&el.opening.name) == Some(Reader::T)
      && !self.bindings.uses_derive(el)
    {
      if let Some(mut props) = Props::jsx(el) {
        match el.children.as_slice() {
          [JSXElementChild::JSXText(text)] => {
            if let Some(SanitizedChild::Text(value)) = build_sanitized_text_content(text) {
              props.children = Some(value);
            }
          }
          [JSXElementChild::JSXExprContainer(JSXExprContainer {
            expr: JSXExpr::Expr(value),
            ..
          })] => {
            props.children = static_text(value);
          }
          _ => {}
        }
        self.sources.insert(el.span, props);
      }
    }
    el.visit_children_with(self);
  }
}

pub(crate) fn inject_call(bindings: &Bindings, call: &mut CallExpr) -> Option<()> {
  if bindings.clones.skip.contains(&call.span) {
    return None;
  }
  let factory = bindings.readers.resolve(call.callee.as_expr()?)?;
  let hash = match factory {
    // React retains the source hash unless the override explicitly requests runtime hashing.
    Reader::CloneElement if bindings.clones.clear.contains(&call.span) => None,
    Reader::CloneElement => Some(bindings.clones.hashes.get(&call.span)?.clone()),
    Reader::CreateElement | Reader::Jsx => Some(call_props(bindings, call, factory)?.hash(None)?.0),
    _ => return None,
  };
  let options = call.args.get_mut(1)?;
  let expr = options.expr.unwrap_parens_mut();
  if !expr.is_object() {
    *expr = Expr::Object(ObjectLit::default());
  }
  expr
    .as_mut_object()?
    .props
    .push(PropOrSpread::Prop(Box::new(Prop::KeyValue(KeyValueProp {
      key: PropName::Ident(IdentName::new("_hash".into(), DUMMY_SP)),
      value: hash.map_or_else(
        || Expr::undefined(DUMMY_SP),
        |hash| Box::new(Expr::Lit(Lit::Str(hash.into()))),
      ),
    }))));
  Some(())
}
