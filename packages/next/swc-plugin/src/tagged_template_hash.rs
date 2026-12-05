use crate::ast::js_number_to_string as js_number;
use crate::hash::JsxHasher;
use std::{cell::Cell, collections::HashMap};
use swc_core::common::{util::take::Take, Mark, SyntaxContext, DUMMY_SP};
use swc_core::ecma::ast::*;
use swc_core::ecma::visit::{Visit, VisitMut, VisitMutWith, VisitWith};

// Port of the compiler's injectTaggedTemplateHash for `msg` and `const t =
// useGT()` / `getGT()`; a template it cannot hash exactly as Babel does is left
// to the runtime.

const SOURCES: [&str; 3] = ["gt-next", "gt-next/server", "gt-i18n"];
const HELPERS: [&str; 11] = [
  "useGT", "getGT", "msg", "plural", "ordinal", "select", "num", "date", "time", "part", "n",
];

struct Scan {
  unresolved: SyntaxContext,
  imports: HashMap<Id, &'static str>,
  hooks: Vec<(Id, Id)>,
  count: Cell<usize>,
}

enum Node {
  Text(String),
  Json(String),
}

/// Adds `$_hash` to each template of `msg` and of `const t = useGT()` that the
/// compiler would hash, and `$_t: 1` to a `t` one whose leading text is its head;
/// `program` must be resolved.
pub fn inject_tagged_template_hashes(program: &mut Program, unresolved_mark: Mark) {
  let Program::Module(module) = &*program else {
    return;
  };
  let imports_gt = module.body.iter().any(|item| {
    matches!(item, ModuleItem::ModuleDecl(ModuleDecl::Import(import))
      if import.src.value.as_str().is_some_and(|src| SOURCES.contains(&src)))
  });
  if !imports_gt {
    return;
  }
  let mut scan = Scan {
    unresolved: SyntaxContext::empty().apply_mark(unresolved_mark),
    imports: HashMap::new(),
    hooks: Vec::new(),
    count: Cell::new(0),
  };
  program.visit_with(&mut scan);
  let hooks = std::mem::take(&mut scan.hooks);
  for (tag, hook) in hooks {
    if matches!(scan.imports.get(&hook), Some(&("useGT" | "getGT"))) {
      scan.imports.insert(tag, "t");
    }
  }
  program.visit_mut_with(&mut scan);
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

impl Scan {
  fn helper(&self, id: &Ident) -> Option<&'static str> {
    self.imports.get(&id.to_id()).copied()
  }

  /// The hash of a template, and whether its tag is a `t` whose holes add no
  /// text before the first value: a `part` hole could.
  fn hash(&self, template: &TaggedTpl) -> Option<(String, bool)> {
    let (tag, args) = match template.tag.unwrap_parens() {
      Expr::Call(call) => (callee(call)?, Some(plain_args(&call.args)?)),
      tag => (tag.as_ident()?, None),
    };
    let is_t = match self.helper(tag)? {
      "t" => !template
        .tpl
        .exprs
        .iter()
        .any(|e| self.part(unwrap_ts(e)).is_some()),
      "msg" => false,
      _ => return None,
    };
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
    let hash = JsxHasher::hash_string(&format!("{{{metadata}\"source\":{}}}", tree(&out)));
    Some((hash, is_t))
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
      // Intl options in the tree are left to the runtime.
      "num" | "date" | "time" if args.len() == 1 => {
        let kind = if helper == "num" { "number" } else { helper };
        out.push(Node::Json(format!("[{},\"{kind}\"]", name()?)));
      }
      _ => return None,
    }
    Some(())
  }

  /// Whether a value is surely a primitive without reading a binding: the
  /// runtime numbers it as an unnamed `_gt_N` variable.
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
      Expr::Ident(id) => id.sym == "undefined" && id.ctxt == self.unresolved,
      _ => false,
    }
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
}

fn option(key: &str, value: Lit) -> PropOrSpread {
  PropOrSpread::Prop(Box::new(Prop::KeyValue(KeyValueProp {
    key: PropName::Ident(IdentName::new(key.into(), DUMMY_SP)),
    value: Box::new(Expr::Lit(value)),
  })))
}

impl VisitMut for Scan {
  fn visit_mut_tagged_tpl(&mut self, template: &mut TaggedTpl) {
    if let Some((hash, is_t)) = self.hash(template) {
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
        options.props.push(option("$_hash", Lit::Str(hash.into())));
        if is_t {
          options.props.push(option("$_t", Lit::Num(1.0.into())));
        }
      }
    }
    template.visit_mut_children_with(self);
  }
}

#[cfg(test)]
#[path = "tagged_template_hash_tests.rs"]
mod tests;
