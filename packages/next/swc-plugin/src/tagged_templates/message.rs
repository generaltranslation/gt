use super::{unwrap_ts, Bindings, Reader};
use crate::{ast::js_number_to_string as js_number, hash::JsxHasher};
use swc_core::{common::util::take::Take, ecma::ast::*};

enum Node {
  Text(String),
  Json(String),
}

fn plain_args(args: &[ExprOrSpread]) -> Option<Vec<&Expr>> {
  args
    .iter()
    .map(|arg| arg.spread.is_none().then_some(&*arg.expr))
    .collect()
}

fn json(text: &str) -> String {
  serde_json::to_string(text).unwrap_or_default()
}

fn utf16_order(a: &str, b: &str) -> std::cmp::Ordering {
  a.encode_utf16().cmp(b.encode_utf16())
}

fn push_text(out: &mut Vec<Node>, text: &str) {
  match out.last_mut() {
    _ if text.is_empty() => {}
    Some(Node::Text(last)) => last.push_str(text),
    _ => out.push(Node::Text(text.into())),
  }
}

fn tree(out: &[Node]) -> String {
  match out {
    [] => "\"\"".into(),
    [Node::Text(text)] => json(text),
    _ => {
      let nodes: Vec<String> = out
        .iter()
        .map(|node| match node {
          Node::Text(text) => json(text),
          Node::Json(raw) => raw.clone(),
        })
        .collect();
      format!("[{}]", nodes.join(","))
    }
  }
}

fn is_boundary(c: char) -> bool {
  matches!(c,
    '\t'..='\r' | ' ' | '\u{85}' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{200E}' | '\u{200F}'
    | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{21}'..='\u{2F}' | '\u{3A}'..='\u{40}'
    | '\u{5B}'..='\u{5E}' | '\u{60}' | '\u{7B}'..='\u{7E}' | '\u{A1}'..='\u{A7}' | '\u{A9}' | '\u{AB}' | '\u{AC}'
    | '\u{AE}' | '\u{B0}' | '\u{B1}' | '\u{B6}' | '\u{BB}' | '\u{BF}' | '\u{D7}' | '\u{F7}' | '\u{2010}'..='\u{2027}'
    | '\u{2030}'..='\u{203E}' | '\u{2041}'..='\u{2053}' | '\u{2055}'..='\u{205E}' | '\u{2190}'..='\u{245F}'
    | '\u{2500}'..='\u{2775}' | '\u{2794}'..='\u{2BFF}' | '\u{2E00}'..='\u{2E7F}' | '\u{3001}'..='\u{3003}'
    | '\u{3008}'..='\u{3020}' | '\u{3030}' | '\u{FD3E}'..='\u{FD3F}' | '\u{FE45}'..='\u{FE46}')
}

fn is_argument_name(name: &str) -> bool {
  !name.is_empty() && !name.chars().any(is_boundary)
}

fn is_exact_key(key: &str) -> bool {
  let Some(number) = key.strip_prefix('=') else {
    return false;
  };
  let digits = number.strip_prefix('-').unwrap_or(number);
  number == "0"
    || (digits.bytes().all(|b| b.is_ascii_digit())
      && !digits.starts_with('0')
      && digits.parse::<u64>().is_ok_and(|n| n <= 9007199254740991))
}

fn variable_name(name: String) -> Option<String> {
  (!name.starts_with("_gt_") && is_argument_name(&name)).then_some(name)
}

fn property_key(prop: &PropOrSpread) -> Option<(String, Option<&Expr>)> {
  let (key, value) = match prop.as_prop()?.as_ref() {
    Prop::Shorthand(id) => (id.sym.to_string(), None),
    Prop::KeyValue(kv) => {
      let key = match &kv.key {
        PropName::Ident(id) => id.sym.to_string(),
        PropName::Str(s) => s.value.as_str()?.to_string(),
        PropName::Num(n) if n.value.fract() == 0.0 && n.value < 1e21 => js_number(n.value),
        _ => return None,
      };
      (key, Some(&*kv.value))
    }
    _ => return None,
  };
  (key != "__proto__").then_some((key, value))
}

pub(crate) fn static_text(expr: &Expr) -> Option<String> {
  match expr.unwrap_parens() {
    Expr::Lit(Lit::Str(s)) => Some(s.value.as_str()?.to_string()),
    Expr::Tpl(tpl) if tpl.exprs.is_empty() => {
      Some(tpl.quasis[0].cooked.as_ref()?.as_str()?.to_string())
    }
    _ => None,
  }
}

fn number(expr: &Expr) -> Option<f64> {
  match expr.unwrap_parens() {
    Expr::Lit(Lit::Num(n)) => Some(n.value),
    Expr::Unary(UnaryExpr {
      op: UnaryOp::Minus,
      arg,
      ..
    }) => match arg.unwrap_parens() {
      Expr::Lit(Lit::Num(n)) => Some(-n.value),
      _ => None,
    },
    _ => None,
  }
}

struct Message<'a> {
  bindings: &'a Bindings,
  count: usize,
}

// The plain tagged form returns the same string and accepts the manifest's existing hash option.
pub(super) fn literal_message(call: &mut CallExpr, bindings: &Bindings) -> Option<TaggedTpl> {
  let [arg] = call.args.as_slice() else {
    return None;
  };
  if arg.spread.is_some()
    || bindings.readers.resolve(call.callee.as_expr()?) != Some(Reader::Msg)
    || bindings.uses_derive(call)
  {
    return None;
  }
  let text = static_text(&arg.expr)?;
  let quoted = json(&text);
  let raw = quoted
    .strip_prefix('"')?
    .strip_suffix('"')?
    .replace('`', "\\`")
    .replace("${", "\\${");
  Some(TaggedTpl {
    span: call.span,
    ctxt: call.ctxt,
    tag: call.callee.as_mut_expr()?.take(),
    type_params: None,
    tpl: Box::new(Tpl {
      span: call.span,
      exprs: Vec::new(),
      quasis: vec![TplElement {
        span: call.span,
        tail: true,
        cooked: Some(text.into()),
        raw: raw.into(),
      }],
    }),
  })
}

pub(super) fn hash(template: &TaggedTpl, bindings: &Bindings) -> Option<(String, bool)> {
  let (tag, args) = match template.tag.unwrap_parens() {
    Expr::Call(call) if !bindings.readers.is_hook(&template.tag) => {
      (&**call.callee.as_expr()?, Some(plain_args(&call.args)?))
    }
    tag => (tag, None),
  };
  let is_msg = bindings.mark_translation_tags && bindings.readers.resolve(tag) == Some(Reader::Msg);
  if (!is_msg && !bindings.is_tag(tag) && !bindings.readers.is_hook(tag))
    || bindings.uses_derive(template)
  {
    return None;
  }
  let (mut context, mut max_chars, mut review) = (String::new(), None, false);
  let props: &[PropOrSpread] = match args.as_deref() {
    None => &[],
    Some([options]) => &options.unwrap_parens().as_object()?.props,
    _ => return None,
  };
  for prop in props {
    let (key, value) = property_key(prop)?;
    let value = value?;
    match key.as_str() {
      "context" => context = static_text(value)?,
      "maxChars" => max_chars = Some(number(value).filter(|n| n.fract() == 0.0)?),
      "requiresReview" => review = value.unwrap_parens().as_lit()?.as_bool()?.value,
      _ => return None,
    }
  }
  let mut metadata = String::new();
  if !context.is_empty() {
    metadata += &format!("\"context\":{},", json(&context));
  }
  metadata += "\"dataFormat\":\"MESSAGE_TREE\",";
  if let Some(max_chars) = max_chars {
    metadata += &format!("\"maxChars\":{},", js_number(max_chars.abs()));
  }
  if review {
    metadata += "\"requiresReview\":true,";
  }
  let mut out = Vec::new();
  Message { bindings, count: 0 }.fragment(&template.tpl, &mut out, false)?;
  Some((
    JsxHasher::hash_string(&format!("{{{metadata}\"source\":{}}}", tree(&out))),
    is_msg,
  ))
}

impl Message<'_> {
  fn fragment(&mut self, tpl: &Tpl, out: &mut Vec<Node>, in_plural: bool) -> Option<()> {
    for (i, quasi) in tpl.quasis.iter().enumerate() {
      push_text(out, quasi.cooked.as_ref()?.as_str()?);
      if let Some(expr) = tpl.exprs.get(i) {
        self.hole(expr, out, in_plural)?;
      }
    }
    Some(())
  }

  fn part<'a>(&self, expr: &'a Expr) -> Option<&'a Tpl> {
    let template = unwrap_ts(expr).as_tagged_tpl()?;
    (self.bindings.helper(&template.tag) == Some("part")).then_some(&template.tpl)
  }

  fn anonymous(&mut self) -> String {
    self.count += 1;
    format!("_gt_{}", self.count)
  }

  fn variable(&mut self, expr: &Expr) -> Option<String> {
    match unwrap_ts(expr) {
      Expr::Object(object) => {
        let [prop] = object.props.as_slice() else {
          return None;
        };
        variable_name(property_key(prop)?.0)
      }
      value => self.bindings.primitive(value).then(|| self.anonymous()),
    }
  }

  fn hole(&mut self, expr: &Expr, out: &mut Vec<Node>, in_plural: bool) -> Option<()> {
    let expr = unwrap_ts(expr);
    if let Some(tpl) = self.part(expr) {
      return self.fragment(tpl, out, in_plural);
    }
    let call = match expr {
      Expr::Object(_) => {
        let name = json(&self.variable(expr)?);
        out.push(Node::Json(format!("[{name}]")));
        return Some(());
      }
      Expr::Ident(_) | Expr::Member(_) if self.bindings.helper(expr) == Some("n") => {
        return in_plural.then(|| out.push(Node::Json("0".into())))
      }
      Expr::Call(call) => call,
      _ => {
        let primitive = self.bindings.primitive(expr);
        return primitive.then(|| out.push(Node::Json(format!("[\"{}\"]", self.anonymous()))));
      }
    };
    let args = plain_args(&call.args)?;
    let helper = self.bindings.helper(call.callee.as_expr()?)?;
    let mut name = || Some(json(&self.variable(args.first()?)?));
    match helper {
      "plural" | "ordinal" | "select" => {
        let [_, branches] = args.as_slice() else {
          return None;
        };
        let name = name()?;
        let mut keyed = std::collections::HashMap::new();
        for prop in &branches.unwrap_parens().as_object()?.props {
          let (key, value) = property_key(prop)?;

          keyed.insert(key, Some(value?));
        }
        keyed.entry("other".into()).or_insert(None);
        let mut keyed: Vec<_> = keyed.into_iter().collect();
        keyed.sort_by(|(a, _), (b, _)| utf16_order(a, b));
        let is_select = helper == "select";
        let mut built = Vec::new();
        for (key, value) in keyed {
          if !is_argument_name(&key) && (is_select || !is_exact_key(&key)) {
            return None;
          }
          let mut branch = Vec::new();
          if let Some(value) = value {
            match value.unwrap_parens() {
              value @ (Expr::Lit(Lit::Str(_)) | Expr::Tpl(_)) => {
                push_text(&mut branch, &static_text(value)?)
              }
              value => self.fragment(self.part(value)?, &mut branch, !is_select)?,
            }
          }
          built.push(format!("{}:{}", json(&key), tree(&branch)));
        }
        let kind = if helper == "ordinal" {
          "selectordinal"
        } else {
          helper
        };
        out.push(Node::Json(format!(
          "[{name},\"{kind}\",{{{}}}]",
          built.join(",")
        )));
      }
      "num" | "date" | "time" if args.len() <= 2 => {
        let kind = if helper == "num" { "number" } else { helper };
        let style = match args.get(1) {
          Some(arg) => format_options(kind, arg)?,
          None => String::new(),
        };
        out.push(Node::Json(format!("[{},\"{kind}\"{style}]", name()?)));
      }
      _ => return None,
    }
    Some(())
  }
}

// Mirrors splitOptions in @generaltranslation/icu. Context (including dynamic
// currency and timeZone) stays on the original expression and out of the hash.
fn format_options(kind: &str, options: &Expr) -> Option<String> {
  let mut fields = std::collections::BTreeMap::new();
  for prop in &options.unwrap_parens().as_object()?.props {
    let (key, value) = property_key(prop)?;
    let context = if kind == "number" {
      matches!(
        key.as_str(),
        "currency"
          | "currencyDisplay"
          | "currencySign"
          | "unitDisplay"
          | "notation"
          | "compactDisplay"
          | "minimumIntegerDigits"
          | "minimumFractionDigits"
          | "maximumFractionDigits"
          | "minimumSignificantDigits"
          | "maximumSignificantDigits"
          | "roundingMode"
          | "roundingPriority"
          | "roundingIncrement"
          | "trailingZeroDisplay"
          | "signDisplay"
          | "useGrouping"
          | "numberingSystem"
          | "localeMatcher"
      )
    } else {
      matches!(
        key.as_str(),
        "timeZone"
          | "calendar"
          | "numberingSystem"
          | "hour12"
          | "hourCycle"
          | "formatMatcher"
          | "localeMatcher"
      )
    };
    if !context {
      fields.insert(key, value?);
    }
  }
  if fields.is_empty() {
    return Some(String::new());
  }
  if let Some(style) = fields.remove("style") {
    let style = static_text(style)?;
    if kind == "number" && style == "unit" && fields.len() == 1 {
      let unit = static_text(fields.get("unit")?)?;
      if unit
        .split('-')
        .any(|part| part.is_empty() || !part.bytes().all(|c| c.is_ascii_lowercase()))
      {
        return None;
      }
      return Some(format!(r#",{{"style":"unit","unit":{}}}"#, json(&unit)));
    }
    if !fields.is_empty() {
      return None;
    }
    return match (kind, style.as_str()) {
      ("number", "decimal") => Some(String::new()),
      ("number", "currency" | "percent")
      | ("date" | "time", "short" | "medium" | "long" | "full") => {
        Some(format!(",{}", json(&style)))
      }
      _ => None,
    };
  }
  if kind == "number" {
    return None;
  }
  let mut options = Vec::new();
  for (key, expr) in fields {
    let value = if key == "fractionalSecondDigits" {
      match number(expr)? {
        n @ (1.0 | 2.0 | 3.0) => js_number(n),
        _ => return None,
      }
    } else {
      let value = static_text(expr)?;
      let valid = match key.as_str() {
        "year" | "day" if kind == "date" => matches!(value.as_str(), "numeric" | "2-digit"),
        "month" if kind == "date" => matches!(
          value.as_str(),
          "numeric" | "2-digit" | "short" | "long" | "narrow"
        ),
        "era" | "weekday" if kind == "date" => {
          matches!(value.as_str(), "short" | "long" | "narrow")
        }
        "hour" | "minute" | "second" => matches!(value.as_str(), "numeric" | "2-digit"),
        "dayPeriod" => matches!(value.as_str(), "short" | "long" | "narrow"),
        "timeZoneName" => matches!(
          value.as_str(),
          "short" | "long" | "shortOffset" | "longOffset" | "shortGeneric" | "longGeneric"
        ),
        _ => false,
      };
      if !valid {
        return None;
      }
      json(&value)
    };
    options.push(format!("{}:{}", json(&key), value));
  }
  Some(format!(",{{{}}}", options.join(",")))
}
