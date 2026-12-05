use crate::hash::JsxHasher;
use std::{
  cell::Cell,
  collections::{HashMap, HashSet},
};
use swc_core::atoms::Atom;
use swc_core::common::{util::take::Take, Mark, SyntaxContext, DUMMY_SP};
use swc_core::ecma::ast::*;
use swc_core::ecma::visit::{Visit, VisitMut, VisitMutWith, VisitWith};

// Port of the compiler's injectTaggedTemplateHash for `const t = useGT()`; a
// template it cannot hash exactly as Babel does is left to the runtime.

const SOURCES: [&str; 3] = ["gt-next", "gt-next/server", "gt-i18n"];
const HELPERS: [&str; 9] = [
  "useGT", "plural", "ordinal", "select", "num", "date", "time", "part", "n",
];
const MAX_BINDING_LOOKUPS: i32 = 1000;

#[derive(Default)]
struct Binding {
  decls: u32,
  init: Option<Box<Expr>>,
  for_of: bool,
  other: bool,
  assigns: Vec<(AssignOp, Box<Expr>)>,
}

struct Scan {
  unresolved: SyntaxContext,
  imports: HashMap<Id, &'static str>,
  bindings: HashMap<Id, Binding>,
  hooks: Vec<(Id, Id)>,
  tags: HashSet<Id>,
  has_eval: bool,
  fn_expr_names: Vec<Atom>,
  count: Cell<usize>,
}

struct Walk {
  path: Vec<Id>,
  left: i32,
}

enum Node {
  Text(String),
  Json(String),
}

enum OptValue {
  Num(f64),
  Bool,
  Str(String),
}

/// Adds `$_hash` to each `t` template of `const t = useGT()` that the compiler would hash; `program` must be resolved.
pub fn inject_tagged_template_hashes(program: &mut Program, unresolved_mark: Mark) {
  let Program::Module(module) = &*program else {
    return;
  };
  let imports_use_gt = module.body.iter().any(|item| {
    matches!(item, ModuleItem::ModuleDecl(ModuleDecl::Import(import))
      if import.src.value.as_str() == Some("gt-next"))
  });
  if !imports_use_gt {
    return;
  }
  let mut scan = Scan {
    unresolved: SyntaxContext::empty().apply_mark(unresolved_mark),
    imports: HashMap::new(),
    bindings: HashMap::new(),
    hooks: Vec::new(),
    tags: HashSet::new(),
    has_eval: false,
    fn_expr_names: Vec::new(),
    count: Cell::new(0),
  };
  program.visit_with(&mut scan);
  for (tag, hook) in std::mem::take(&mut scan.hooks) {
    let binding = &scan.bindings[&tag];
    if scan.imports.get(&hook) == Some(&"useGT")
      && binding.decls == 1
      && !binding.other
      && binding.assigns.is_empty()
    {
      scan.tags.insert(tag);
    }
  }
  if !scan.tags.is_empty() {
    program.visit_mut_with(&mut scan);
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
  expr.unwrap_parens().as_ident()
}

fn callee(call: &CallExpr) -> Option<&Ident> {
  ident(call.callee.as_expr()?)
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

fn js_number(value: f64) -> String {
  if value.abs() < 1e21 {
    format!("{value}")
  } else {
    format!("{value:e}").replace('e', "e+")
  }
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

fn static_text(expr: &Expr) -> Option<String> {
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

const NUMBER_CONTEXT: &str = "currency currencyDisplay currencySign unitDisplay notation \
  compactDisplay minimumIntegerDigits minimumFractionDigits maximumFractionDigits \
  minimumSignificantDigits maximumSignificantDigits roundingMode roundingPriority roundingIncrement \
  trailingZeroDisplay signDisplay useGrouping numberingSystem localeMatcher";
const DATE_TIME_CONTEXT: &str =
  "timeZone calendar numberingSystem hour12 hourCycle formatMatcher localeMatcher";

fn field_values(key: &str) -> Option<&'static str> {
  Some(match key {
    "era" | "weekday" | "dayPeriod" => "short long narrow",
    "year" | "day" | "hour" | "minute" | "second" => "numeric 2-digit",
    "month" => "numeric 2-digit short long narrow",
    "timeZoneName" => "short long shortOffset longOffset shortGeneric longGeneric",
    _ => return None,
  })
}

fn listed(list: &str, key: &str) -> bool {
  list.split_whitespace().any(|item| item == key)
}

/// The style a tree holds for Intl options, as splitOptions and styleProblem read them; `Some(None)` is no style.
fn style(kind: &str, options: &[(String, OptValue)]) -> Option<Option<String>> {
  let get = |key: &str| options.iter().find(|(k, _)| k == key).map(|(_, v)| v);
  let text = |key: &str| match get(key) {
    Some(OptValue::Str(s)) => Some(s.as_str()),
    _ => None,
  };
  if kind == "number" {
    if options.iter().any(|(k, _)| k != "style" && k != "unit") {
      return None;
    }
    return match (get("style"), text("style"), get("unit")) {
      (_, Some("unit"), _) => {
        let unit = text("unit")?;
        let valid = unit
          .split('-')
          .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_lowercase()));
        valid.then(|| Some(format!("{{\"style\":\"unit\",\"unit\":{}}}", json(unit))))
      }
      (_, _, Some(_)) => None,
      (None, _, _) | (_, Some("decimal"), _) => Some(None),
      (_, Some(name @ ("currency" | "percent")), _) => Some(Some(json(name))),
      _ => None,
    };
  }
  if let Some(value) = get("style") {
    return match value {
      OptValue::Str(name)
        if options.len() == 1 && ["full", "long", "medium", "short"].contains(&name.as_str()) =>
      {
        Some(Some(json(name)))
      }
      _ => None,
    };
  }
  let mut fields = Vec::new();
  for (key, value) in options {
    let time_field = "hour minute second fractionalSecondDigits dayPeriod timeZoneName";
    if kind == "time" && !listed(time_field, key) {
      return None;
    }
    let value = match value {
      OptValue::Num(n) if key == "fractionalSecondDigits" && [1.0, 2.0, 3.0].contains(n) => {
        js_number(*n)
      }
      OptValue::Str(s) if listed(field_values(key)?, s) => json(s),
      _ => return None,
    };
    fields.push(format!("{}:{value}", json(key)));
  }
  fields.sort();
  Some((!fields.is_empty()).then(|| format!("{{{}}}", fields.join(","))))
}

impl Scan {
  fn binding(&mut self, id: &Ident) -> &mut Binding {
    self.bindings.entry(id.to_id()).or_default()
  }

  fn helper(&self, id: &Ident) -> Option<&'static str> {
    self.imports.get(&id.to_id()).copied()
  }

  fn hash(&self, template: &TaggedTpl) -> Option<String> {
    let (tag, args) = match template.tag.unwrap_parens() {
      Expr::Call(call) => (callee(call)?, Some(plain_args(&call.args)?)),
      tag => (tag.as_ident()?, None),
    };
    if !self.tags.contains(&tag.to_id()) {
      return None;
    }
    let (mut context, mut max_chars, mut review) = (String::new(), None, false);
    let props: &[PropOrSpread] = match args.as_deref() {
      None => &[],
      Some([options]) => &options.unwrap_parens().as_object()?.props,
      _ => return None,
    };
    for prop in props {
      let kv = prop.as_prop()?.as_key_value()?;
      match kv.key.as_ident()?.sym.as_str() {
        "context" => context = static_text(&kv.value)?,
        "maxChars" => max_chars = Some(number(&kv.value).filter(|n| n.fract() == 0.0)?),
        "requiresReview" => review = kv.value.unwrap_parens().as_lit()?.as_bool()?.value,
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
    self.count.set(0);
    self.fragment(&template.tpl, &mut out, false)?;
    Some(JsxHasher::hash_string(&format!(
      "{{{metadata}\"source\":{}}}",
      tree(&out)
    )))
  }

  fn fragment(&self, tpl: &Tpl, out: &mut Vec<Node>, in_plural: bool) -> Option<()> {
    for (i, quasi) in tpl.quasis.iter().enumerate() {
      push_text(out, quasi.cooked.as_ref()?.as_str()?);
      if let Some(expr) = tpl.exprs.get(i) {
        self.hole(expr, out, in_plural)?;
      }
    }
    Some(())
  }

  fn part<'a>(&self, expr: &'a Expr) -> Option<&'a Tpl> {
    let template = expr.as_tagged_tpl()?;
    (self.helper(ident(&template.tag)?) == Some("part")).then_some(&template.tpl)
  }

  fn anonymous(&self) -> String {
    self.count.set(self.count.get() + 1);
    format!("_gt_{}", self.count.get())
  }

  fn variable(&self, expr: &Expr) -> Option<String> {
    match unwrap_ts(expr) {
      Expr::Object(object) => {
        let [prop] = object.props.as_slice() else {
          return None;
        };
        variable_name(property_key(prop)?.0)
      }
      value => self.primitive(value).then(|| self.anonymous()),
    }
  }

  fn hole(&self, expr: &Expr, out: &mut Vec<Node>, in_plural: bool) -> Option<()> {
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
      Expr::Ident(id) if self.helper(id) == Some("n") => {
        return in_plural.then(|| out.push(Node::Json("0".into())))
      }
      Expr::Call(call) => call,
      _ => {
        let primitive = self.primitive(expr);
        return primitive.then(|| out.push(Node::Json(format!("[\"{}\"]", self.anonymous()))));
      }
    };
    let args = plain_args(&call.args)?;
    let helper = self.helper(callee(call)?)?;
    let name = || Some(json(&self.variable(args.first()?)?));
    match helper {
      "plural" | "ordinal" | "select" => {
        let [_, branches] = args.as_slice() else {
          return None;
        };
        let name = name()?;
        let mut keyed = Vec::new();
        for prop in &branches.unwrap_parens().as_object()?.props {
          let (key, value) = property_key(prop)?;
          if keyed.iter().any(|(k, _)| *k == key) {
            return None;
          }
          keyed.push((key, Some(value?)));
        }
        if !keyed.iter().any(|(k, _)| k == "other") {
          keyed.push(("other".into(), None));
        }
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
      "num" | "date" | "time" => {
        if args.len() > 2 {
          return None;
        }
        let name = name()?;
        let kind = if helper == "num" { "number" } else { helper };
        let context = if helper == "num" {
          NUMBER_CONTEXT
        } else {
          DATE_TIME_CONTEXT
        };
        let mut options: Vec<(String, OptValue)> = Vec::new();
        if let Some(object) = args.get(1) {
          for prop in &object.unwrap_parens().as_object()?.props {
            let (key, value) = property_key(prop)?;
            if listed(context, &key) {
              continue;
            }
            let value = value?;
            let value = match (number(value), value.unwrap_parens()) {
              (Some(n), _) => OptValue::Num(n),
              (_, Expr::Lit(Lit::Bool(_))) => OptValue::Bool,
              _ => OptValue::Str(static_text(value)?),
            };
            options.retain(|(k, _)| *k != key);
            options.push((key, value));
          }
        }
        out.push(Node::Json(match style(kind, &options)? {
          Some(style) => format!("[{name},\"{kind}\",{style}]"),
          None => format!("[{name},\"{kind}\"]"),
        }));
      }
      _ => return None,
    }
    Some(())
  }

  fn primitive(&self, expr: &Expr) -> bool {
    let walk = &mut Walk {
      path: Vec::new(),
      left: MAX_BINDING_LOOKUPS,
    };
    self.is_primitive(expr, walk)
  }

  fn is_primitive(&self, expr: &Expr, walk: &mut Walk) -> bool {
    match unwrap_ts(expr) {
      Expr::Lit(lit) => !matches!(lit, Lit::Regex(_)),
      Expr::Tpl(_) | Expr::Unary(_) | Expr::Update(_) => true,
      Expr::Bin(bin) => match bin.op {
        BinaryOp::LogicalAnd | BinaryOp::LogicalOr | BinaryOp::NullishCoalescing => {
          self.is_primitive(&bin.left, walk) && self.is_primitive(&bin.right, walk)
        }
        _ => true,
      },
      Expr::New(new) => {
        ident(&new.callee).is_some_and(|id| id.sym == "Date" && id.ctxt == self.unresolved)
      }
      Expr::Cond(cond) => self.is_primitive(&cond.cons, walk) && self.is_primitive(&cond.alt, walk),
      Expr::Seq(seq) => seq.exprs.last().is_some_and(|e| self.is_primitive(e, walk)),
      Expr::Assign(assign) => match assign.op {
        AssignOp::AndAssign | AssignOp::OrAssign | AssignOp::NullishAssign => {
          (match &assign.left {
            AssignTarget::Simple(SimpleAssignTarget::Ident(id)) => {
              self.is_primitive_ident(&id.to_id(), walk)
            }
            AssignTarget::Simple(SimpleAssignTarget::Paren(paren)) => {
              self.is_primitive(&paren.expr, walk)
            }
            _ => false,
          }) && self.is_primitive(&assign.right, walk)
        }
        AssignOp::Assign => self.is_primitive(&assign.right, walk),
        _ => true,
      },
      Expr::Ident(id) => self.is_primitive_ident(&id.to_id(), walk),
      _ => false,
    }
  }

  fn is_primitive_ident(&self, id: &Id, walk: &mut Walk) -> bool {
    if &*id.0 == "undefined" {
      return id.1 == self.unresolved;
    }
    let Some(binding) = self.bindings.get(id) else {
      return false;
    };
    if self.has_eval || binding.decls != 1 || binding.for_of || binding.other {
      return false;
    }
    if walk.path.contains(id) {
      return true;
    }
    walk.left -= 1;
    if walk.left < 0 {
      return false;
    }
    walk.path.push(id.clone());
    let proven = binding
      .init
      .as_ref()
      .is_none_or(|init| self.is_primitive(init, walk))
      && binding.assigns.iter().all(|(op, right)| match op {
        AssignOp::Assign => self.is_primitive(right, walk),
        AssignOp::AndAssign | AssignOp::OrAssign | AssignOp::NullishAssign => {
          self.is_primitive_ident(id, walk) && self.is_primitive(right, walk)
        }
        _ => true,
      });
    walk.path.pop();
    proven
  }
}

impl Visit for Scan {
  fn visit_import_decl(&mut self, import: &ImportDecl) {
    if !import
      .src
      .value
      .as_str()
      .is_some_and(|src| SOURCES.contains(&src))
    {
      return;
    }
    for specifier in &import.specifiers {
      let ImportSpecifier::Named(named) = specifier else {
        continue;
      };
      let imported = match &named.imported {
        Some(ModuleExportName::Ident(id)) => id.sym.as_str(),
        Some(ModuleExportName::Str(s)) => s.value.as_str().unwrap_or_default(),
        None => named.local.sym.as_str(),
      };
      if let Some(helper) = HELPERS.iter().find(|h| **h == imported) {
        self.imports.insert(named.local.to_id(), *helper);
      }
    }
  }

  fn visit_var_decl(&mut self, decl: &VarDecl) {
    for declarator in &decl.decls {
      let (Pat::Ident(id), VarDeclKind::Const, Some(init)) =
        (&declarator.name, decl.kind, &declarator.init)
      else {
        continue;
      };
      let init = init.unwrap_parens();
      let init = init.as_await_expr().map_or(init, |a| a.arg.unwrap_parens());
      if let Some(hook) = init.as_call().and_then(callee) {
        self.hooks.push((id.to_id(), hook.to_id()));
      }
    }
    decl.visit_children_with(self);
  }

  fn visit_var_declarator(&mut self, declarator: &VarDeclarator) {
    if let Pat::Ident(id) = &declarator.name {
      let init = declarator.init.clone();
      let shadows_fn_expr = self.fn_expr_names.contains(&id.sym);
      let binding = self.binding(id);
      binding.decls += 1;
      binding.init = init;
      binding.other |= shadows_fn_expr;
    } else {
      declarator.name.visit_with(self);
    }
    declarator.init.visit_with(self);
  }

  fn visit_binding_ident(&mut self, id: &BindingIdent) {
    self.binding(id).other = true;
  }

  fn visit_fn_decl(&mut self, decl: &FnDecl) {
    self.binding(&decl.ident).other = true;
    decl.function.visit_with(self);
  }

  fn visit_fn_expr(&mut self, expr: &FnExpr) {
    let names = self.fn_expr_names.len();
    self
      .fn_expr_names
      .extend(expr.ident.as_ref().map(|id| id.sym.clone()));
    expr.function.visit_with(self);
    self.fn_expr_names.truncate(names);
  }

  fn visit_class_decl(&mut self, decl: &ClassDecl) {
    self.binding(&decl.ident).other = true;
    decl.class.visit_with(self);
  }

  fn visit_assign_expr(&mut self, assign: &AssignExpr) {
    if let AssignTarget::Simple(SimpleAssignTarget::Ident(id)) = &assign.left {
      let right = assign.right.clone();
      self.binding(id).assigns.push((assign.op, right));
    } else {
      assign.left.visit_with(self);
    }
    assign.right.visit_with(self);
  }

  fn visit_for_of_stmt(&mut self, stmt: &ForOfStmt) {
    if let ForHead::VarDecl(decl) = &stmt.left {
      for declarator in &decl.decls {
        if let Pat::Ident(id) = &declarator.name {
          self.binding(id).for_of = true;
        }
      }
    }
    stmt.visit_children_with(self);
  }

  fn visit_ident(&mut self, id: &Ident) {
    self.has_eval |= id.sym == "eval" && id.ctxt == self.unresolved;
  }
}

impl VisitMut for Scan {
  fn visit_mut_tagged_tpl(&mut self, template: &mut TaggedTpl) {
    if let Some(hash) = self.hash(template) {
      let property = PropOrSpread::Prop(Box::new(Prop::KeyValue(KeyValueProp {
        key: PropName::Ident(IdentName::new("$_hash".into(), DUMMY_SP)),
        value: Box::new(Expr::Lit(Lit::Str(Str {
          span: DUMMY_SP,
          value: hash.into(),
          raw: None,
        }))),
      })));
      match template.tag.unwrap_parens_mut() {
        Expr::Call(call) => {
          if let Expr::Object(options) = call.args[0].expr.unwrap_parens_mut() {
            options.props.push(property);
          }
        }
        _ => {
          let args = vec![ExprOrSpread {
            spread: None,
            expr: Box::new(Expr::Object(ObjectLit {
              span: DUMMY_SP,
              props: vec![property],
            })),
          }];
          *template.tag = Expr::Call(CallExpr {
            callee: Callee::Expr(template.tag.take()),
            args,
            ..Default::default()
          });
        }
      }
    }
    template.visit_mut_children_with(self);
  }
}

#[cfg(test)]
#[path = "tagged_template_hash_tests.rs"]
mod tests;
