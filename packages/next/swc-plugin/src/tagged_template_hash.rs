use crate::ast::js_number_to_string as js_number;
use crate::hash::JsxHasher;
use std::{cell::Cell, collections::HashMap};
use swc_core::atoms::Atom;
use swc_core::common::{util::take::Take, Mark, SyntaxContext, DUMMY_SP};
use swc_core::ecma::ast::*;
use swc_core::ecma::visit::{Visit, VisitMut, VisitMutWith, VisitWith};

// Port of the compiler's injectTaggedTemplateHash for `msg`, `const t =
// useGT()` / `getGT()` and a parameter each call in the file passes such a `t`;
// a template it cannot hash exactly as Babel does is left to the runtime.

const SOURCES: [&str; 3] = ["gt-next", "gt-next/server", "gt-i18n"];
const HELPERS: [&str; 11] = [
  "useGT", "getGT", "msg", "plural", "ordinal", "select", "num", "date", "time", "part", "n",
];

#[derive(Default)]
struct Scan {
  unresolved: SyntaxContext,
  imports: HashMap<Id, &'static str>,
  hooks: Vec<(Id, Id)>,
  count: Cell<usize>,
  /// Every occurrence of each name, and each binding or assignment of it.
  seen: HashMap<Id, usize>,
  bound: HashMap<Id, usize>,
  /// The occurrences of a name that a call site analysis can read.
  uses: HashMap<Id, Vec<Use>>,
  params: HashMap<Id, (usize, Slot)>,
  functions: Vec<Function>,
  /// The keys of each object literal a name holds, and whether in an array.
  objects: HashMap<Id, (Vec<Vec<Atom>>, bool)>,
  eval: bool,
}

/// How a function is reached: by its name, or by a key of an object literal.
enum Function {
  Named(Id),
  Key(Id, Atom),
}

enum Slot {
  Index(usize),
  Prop(Atom),
}

enum Use {
  Call(Vec<Option<Id>>),
  /// A JSX element's attributes; a spread has no name.
  Jsx(Vec<(Option<Atom>, Option<Id>)>),
  /// `x.key`, called with its arguments, or `x.map((item) => …)` with its item.
  Member(Atom, Option<Vec<Option<Id>>>, Option<Id>),
}

impl Use {
  fn arg(&self, slot: &Slot) -> Option<&Id> {
    match (self, slot) {
      (Use::Call(args) | Use::Member(_, Some(args), _), Slot::Index(i)) => args.get(*i)?.as_ref(),
      (Use::Jsx(attrs), Slot::Prop(name)) => attrs
        .iter()
        .rev()
        .find(|(n, _)| n.as_ref().is_none_or(|n| n == name))?
        .1
        .as_ref(),
      _ => None,
    }
  }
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
    ..Default::default()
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

fn ident_args(args: &[ExprOrSpread]) -> Vec<Option<Id>> {
  let plain = args.iter().take_while(|arg| arg.spread.is_none());
  plain
    .map(|arg| ident(&arg.expr).map(Ident::to_id))
    .collect()
}

fn member(expr: &Expr) -> Option<(&Ident, &Atom)> {
  let member = expr.unwrap_parens().as_member()?;
  Some((ident(&member.obj)?, &member.prop.as_ident()?.sym))
}

fn static_key(key: &PropName) -> Option<Atom> {
  match key {
    PropName::Ident(id) => Some(id.sym.clone()),
    PropName::Str(s) => Some(s.value.as_str()?.into()),
    _ => None,
  }
}

/// The keys and values of an object literal whose values cannot read `this`,
/// which a call by key would set to the object.
fn this_free_props(expr: &Expr) -> Option<Vec<(Atom, &Expr)>> {
  let props = &expr.unwrap_parens().as_object()?.props;
  props
    .iter()
    .map(|prop| {
      let kv = prop.as_prop()?.as_key_value()?;
      match kv.value.unwrap_parens() {
        Expr::Lit(_) | Expr::Tpl(_) | Expr::Arrow(_) | Expr::JSXElement(_) => {
          Some((static_key(&kv.key)?, &*kv.value))
        }
        _ => None,
      }
    })
    .collect()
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

  /// Whether a parameter only ever holds a `t`: its function is called only in
  /// this file, and each call passes a `t` in its place. `seen` holds the
  /// parameters being proven, which recursive calls may pass.
  fn receives_t(&self, id: &Id, seen: &mut Vec<Id>) -> bool {
    if self.imports.get(id) == Some(&"t") {
      return true;
    }
    let Some((function, slot)) = self.params.get(id) else {
      return false;
    };
    if self.eval || self.bound.get(id) != Some(&1) {
      return false;
    }
    if seen.contains(id) {
      return true;
    }
    seen.push(id.clone());
    let passed = self
      .call_sites(&self.functions[*function])
      .is_some_and(|sites| {
        !sites.is_empty()
          && sites
            .iter()
            .all(|site| site.arg(slot).is_some_and(|arg| self.receives_t(arg, seen)))
      });
    seen.pop();
    passed
  }

  /// Each use of a name, when every occurrence besides its declaration is one.
  fn uses_only(&self, id: &Id) -> Option<&[Use]> {
    let uses = self.uses.get(id).map_or(&[][..], Vec::as_slice);
    (self.seen.get(id) == Some(&(uses.len() + 1))).then_some(uses)
  }

  /// Every call of a function, or None when it may be reached another way.
  fn call_sites(&self, function: &Function) -> Option<Vec<&Use>> {
    let (holder, key) = match function {
      Function::Named(id) => {
        let uses = self.uses_only(id)?;
        let calls = uses.iter().all(|u| matches!(u, Use::Call(_) | Use::Jsx(_)));
        return calls.then(|| uses.iter().collect());
      }
      Function::Key(holder, key) => (holder, key),
    };
    let (keys, array) = self.objects.get(holder)?;
    let mut holders = vec![holder.clone()];
    if *array {
      holders = self
        .uses_only(holder)?
        .iter()
        .map(|u| match u {
          Use::Member(name, _, Some(item)) if name == "map" || name == "forEach" => {
            Some(item.clone())
          }
          _ => None,
        })
        .collect::<Option<_>>()?;
    }
    let mut sites = Vec::new();
    for holder in &holders {
      for site in self.uses_only(holder)? {
        let Use::Member(name, call, _) = site else {
          return None;
        };
        if keys.iter().any(|k| !k.contains(name)) || (name == key && call.is_none()) {
          return None;
        }
        if name == key {
          sites.push(site);
        }
      }
    }
    Some(sites)
  }

  fn add_use(&mut self, id: &Ident, site: Use) {
    self.uses.entry(id.to_id()).or_default().push(site);
  }

  fn add_function<'a>(&mut self, function: Function, params: impl Iterator<Item = &'a Pat>) {
    let index = self.functions.len();
    self.functions.push(function);
    for (i, pat) in params.enumerate() {
      match pat {
        Pat::Ident(id) => {
          self.params.insert(id.to_id(), (index, Slot::Index(i)));
        }
        Pat::Object(props) if i == 0 => {
          for prop in &props.props {
            let (key, id) = match prop {
              ObjectPatProp::Assign(a) if a.value.is_none() => (Some(a.key.sym.clone()), &a.key),
              ObjectPatProp::KeyValue(kv) => match &*kv.value {
                Pat::Ident(id) => (static_key(&kv.key), id),
                _ => continue,
              },
              _ => continue,
            };
            if let Some(key) = key {
              self.params.insert(id.to_id(), (index, Slot::Prop(key)));
            }
          }
        }
        _ => {}
      }
    }
  }

  fn add_declared(&mut self, id: &Ident, init: &Expr) {
    let named = Function::Named(id.to_id());
    let (objects, array): (Vec<&Expr>, bool) = match init.unwrap_parens() {
      Expr::Arrow(arrow) => return self.add_function(named, arrow.params.iter()),
      Expr::Fn(f) if f.ident.is_none() => {
        return self.add_function(named, f.function.params.iter().map(|p| &p.pat))
      }
      Expr::Array(array) => {
        let elems = array
          .elems
          .iter()
          .map(|e| Some(&*e.as_ref().filter(|e| e.spread.is_none())?.expr));
        let Some(elems) = elems.collect() else {
          return;
        };
        (elems, true)
      }
      object => (vec![object], false),
    };
    let Some(objects) = objects
      .into_iter()
      .map(this_free_props)
      .collect::<Option<Vec<_>>>()
    else {
      return;
    };
    for (key, value) in objects.iter().flatten() {
      if let Expr::Arrow(arrow) = value.unwrap_parens() {
        self.add_function(Function::Key(id.to_id(), key.clone()), arrow.params.iter());
      }
    }
    let keys = objects
      .iter()
      .map(|props| props.iter().map(|(key, _)| key.clone()).collect());
    self.objects.insert(id.to_id(), (keys.collect(), array));
  }

  /// The hash of a template, and whether its tag is a `t` whose holes add no
  /// text before the first value: a `part` hole could.
  fn hash(&self, template: &TaggedTpl) -> Option<(String, bool)> {
    let (tag, args) = match template.tag.unwrap_parens() {
      Expr::Call(call) => (callee(call)?, Some(plain_args(&call.args)?)),
      tag => (tag.as_ident()?, None),
    };
    let kind = self.helper(tag);
    let kind = kind.or_else(|| {
      self
        .receives_t(&tag.to_id(), &mut Vec::new())
        .then_some("t")
    });
    let is_t = match kind? {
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

  fn visit_ident(&mut self, id: &Ident) {
    *self.seen.entry(id.to_id()).or_default() += 1;
    self.eval |= id.sym == "eval" && id.ctxt == self.unresolved;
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
    let params = decl.function.params.iter().map(|p| &p.pat);
    self.add_function(Function::Named(decl.ident.to_id()), params);
    decl.visit_children_with(self);
  }

  // An export is one more occurrence, which no call site analysis reads.
  fn visit_export_decl(&mut self, export: &ExportDecl) {
    let names: Vec<&Ident> = match &export.decl {
      Decl::Fn(f) => vec![&f.ident],
      Decl::Var(var) => var
        .decls
        .iter()
        .filter_map(|d| Some(&d.name.as_ident()?.id))
        .collect(),
      _ => vec![],
    };
    names.into_iter().for_each(|id| self.visit_ident(id));
    export.visit_children_with(self);
  }

  fn visit_call_expr(&mut self, call: &CallExpr) {
    if let Some(callee) = call.callee.as_expr() {
      if let Some(id) = ident(callee) {
        self.add_use(id, Use::Call(ident_args(&call.args)));
      } else if let Some((holder, name)) = member(callee) {
        let item = match call.args.as_slice() {
          [ExprOrSpread { spread: None, expr }] => expr
            .unwrap_parens()
            .as_arrow()
            .filter(|arrow| arrow.params.len() <= 2)
            .and_then(|arrow| Some(arrow.params.first()?.as_ident()?.to_id())),
          _ => None,
        };
        self.add_use(
          holder,
          Use::Member(name.clone(), Some(ident_args(&call.args)), item),
        );
      }
    }
    for arg in call.args.iter().filter(|arg| arg.spread.is_none()) {
      if let Some((holder, name)) = member(&arg.expr) {
        self.add_use(holder, Use::Member(name.clone(), None, None));
      }
    }
    call.visit_children_with(self);
  }

  fn visit_jsx_expr_container(&mut self, container: &JSXExprContainer) {
    if let JSXExpr::Expr(expr) = &container.expr {
      if let Some((holder, name)) = member(expr) {
        self.add_use(holder, Use::Member(name.clone(), None, None));
      }
    }
    container.visit_children_with(self);
  }

  fn visit_jsx_opening_element(&mut self, element: &JSXOpeningElement) {
    if let JSXElementName::Ident(id) = &element.name {
      let attrs = element.attrs.iter().filter_map(|attr| match attr {
        JSXAttrOrSpread::SpreadElement(_) => Some((None, None)),
        JSXAttrOrSpread::JSXAttr(attr) => {
          let JSXAttrName::Ident(name) = &attr.name else {
            return None;
          };
          let value = match &attr.value {
            Some(JSXAttrValue::JSXExprContainer(JSXExprContainer {
              expr: JSXExpr::Expr(expr),
              ..
            })) => ident(expr).map(Ident::to_id),
            _ => None,
          };
          Some((Some(name.sym.clone()), value))
        }
      });
      self.add_use(id, Use::Jsx(attrs.collect()));
    }
    element.visit_children_with(self);
  }

  // Its name repeats the opening element's.
  fn visit_jsx_closing_element(&mut self, _: &JSXClosingElement) {}

  fn visit_var_decl(&mut self, decl: &VarDecl) {
    for declarator in &decl.decls {
      let (Pat::Ident(id), Some(init)) = (&declarator.name, &declarator.init) else {
        continue;
      };
      self.add_declared(id, init);
      if decl.kind != VarDeclKind::Const {
        continue;
      }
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
