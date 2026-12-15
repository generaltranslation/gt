use crate::ast::ScopeTracker;
use swc_core::ecma::ast::Id;

// For tracking statistics for the plugin
#[derive(Default)]
pub struct Statistics {
  pub jsx_element_count: u32,
  pub dynamic_content_violations: u32,
}

// For tracking the current state during AST traversal
#[derive(Default)]
pub struct TraversalState {
  /// Track whether we're inside a translation component (T, Plural, etc.)
  pub in_translation_component: bool,
  /// Track whether we're inside a variable component (Var, Num, Currency, DateTime, RelativeTime, Derive)
  pub in_variable_component: bool,
  /// Track whether we're inside a JSX attribute expression (to ignore them)
  pub in_jsx_attribute: bool,
}

// For tracking gt-next imports and their aliases
#[derive(Default)]
pub struct ImportTracker {
  /// Scope tracker for tracking variables
  pub scope_tracker: ScopeTracker,
  /// The bindings of gt-next namespace imports, as the resolver names them
  pub namespace_ids: std::collections::HashSet<Id>,
  /// Named derive imports, including aliases that another binding can shadow.
  pub derive_ids: std::collections::HashSet<Id>,
}

impl ImportTracker {
  pub fn new() -> Self {
    Self::default()
  }
}
