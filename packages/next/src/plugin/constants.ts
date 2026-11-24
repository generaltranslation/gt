export const BABEL_PLUGIN_SUPPORT = '17.0.0';

export const SWC_PLUGIN_SUPPORT = '16.1.0';

// Next.js changed its swc_plugin_runner ABI (33 to 34) in this canary, so each side of it needs its own wasm build.
export const SWC_PLUGIN_CURRENT_ABI_SUPPORT = '16.4.0-canary.15';
export const SWC_PLUGIN_CURRENT_WASM = 'gt_swc_plugin.wasm';
export const SWC_PLUGIN_LEGACY_WASM = 'gt_swc_plugin_legacy.wasm';

// Minimum Next versions for feature-specific plugin behavior.
export const ROOT_PARAM_STABILITY = {
  unsupported: '0.0.0',
  unstable: '15.2.0',
  experimental: '15.5.0',
  stable: '16.3.0',
};

export const STABLE_TURBO_CONFIG_VERSION = '15.3.0';

export const LOCALE_REFRESH_SUPPORT = '16.1.0';

// The first version with compiler.runAfterProductionCompile.
export const AFTER_PRODUCTION_COMPILE_SUPPORT = '15.4.0';
