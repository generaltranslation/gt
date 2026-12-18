import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { GT, M } from 'gt-i18n';
import { createGlobalSingleton } from 'gt-i18n/internal';
import type { GTPlugin, GTState, InitializeGTSPAOptions } from '../types';
import { initializeGT } from './config';
import { createGTRuntime } from './state';

type SPARuntime = {
  initialization?: Promise<GTPlugin>;
  state?: GTState;
};

const spaRuntime = /* @__PURE__ */ createGlobalSingleton<SPARuntime>({
  namespace: 'vue',
  key: 'spaRuntime',
  notInitialized: () => 'The browser SPA runtime is not initialized',
});

/**
 * Await this before importing modules that translate at module scope.
 * @param options - GT configuration and initial browser locale.
 */
export async function initializeGTSPA(
  options: InitializeGTSPAOptions
): Promise<GTPlugin> {
  assertBrowser('initializeGTSPA');
  if (!spaRuntime.isInitialized()) spaRuntime.set({});
  const manager = spaRuntime.get();
  return (manager.initialization ??= initialize(manager, options).catch(
    (error: unknown) => {
      manager.initialization = undefined;
      throw error;
    }
  ));
}

async function initialize(
  manager: SPARuntime,
  options: InitializeGTSPAOptions
) {
  const { locale, ...config } = options;
  initializeGT(config);
  const { plugin, state, activate } = createGTRuntime({ locale }, true);
  await plugin.loadTranslations(plugin.getLocale());
  activate();
  manager.state = state;
  return plugin;
}

function assertBrowser(name: string) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt-vue',
        severity: 'Error',
        whatHappened: `${name}() cannot run in a server-rendered environment`,
        fix: 'Use createGT({ locale }) once per server request and useGT() or useMessages() in components',
      })
    );
  }
}

function getRuntime(name: 't' | 'm') {
  assertBrowser(name);
  const state = spaRuntime.isInitialized() && spaRuntime.get().state;
  if (!state) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt-vue',
        severity: 'Error',
        whatHappened: `${name}() ran before the GT Vue SPA runtime finished initializing`,
        fix: 'Await initializeGTSPA() in a bootstrap module, then dynamically import the application entry point',
      })
    );
  }
  return state;
}

export const t: GT = ((...args: Parameters<GT>) =>
  getRuntime('t').t(...args)) as GT;
export const m: M = (message, values) => getRuntime('m').m(message, values);
