//! JSX and React factories share the same static props and persisted JSX hash.
use crate::{
  hash::{JsxHasher, SanitizedChild, SanitizedChildren, SanitizedData},
  readers::{unwrap_ts, Reader},
  tagged_templates::{message::static_text, Bindings},
};
use swc_core::{common::DUMMY_SP, ecma::ast::*};

#[derive(Default)]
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

pub(crate) fn inject_call(bindings: &Bindings, call: &mut CallExpr) -> Option<()> {
  let readers = &bindings.readers;
  let factory = readers.resolve(call.callee.as_expr()?)?;
  let [component, options, rest @ ..] = call.args.as_mut_slice() else {
    return None;
  };
  if component.spread.is_some()
    || options.spread.is_some()
    || readers.resolve(&component.expr) != Some(Reader::T)
  {
    return None;
  }
  if bindings.uses_derive(&*options.expr) {
    return None;
  }
  let mut props = Props::default();
  match (factory, rest) {
    (Reader::CreateElement, [child]) if child.spread.is_none() => {
      props.set("children", &child.expr)?
    }
    (Reader::CreateElement, []) | (Reader::Jsx, [] | [ExprOrSpread { spread: None, .. }]) => {}
    _ => return None,
  }
  match options.expr.unwrap_parens() {
    Expr::Lit(Lit::Null(_)) if factory == Reader::CreateElement => {}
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
  let (hash, _) = props.hash(None)?;
  let expr = options.expr.unwrap_parens_mut();
  if !expr.is_object() {
    *expr = Expr::Object(ObjectLit::default());
  }
  expr
    .as_mut_object()?
    .props
    .push(PropOrSpread::Prop(Box::new(Prop::KeyValue(KeyValueProp {
      key: PropName::Ident(IdentName::new("_hash".into(), DUMMY_SP)),
      value: Box::new(Expr::Lit(Lit::Str(hash.into()))),
    }))));
  Some(())
}
