import {
  Fragment,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react';
import { getTranslationsSnapshot } from '@generaltranslation/react-core/pure';
import type { ReadonlyConditionStoreInterface } from 'gt-i18n/internal';
import type { GTRouterState } from './types';

export type GTConditionSource = Pick<
  ReadonlyConditionStoreInterface,
  'getLocale' | 'getRegion' | 'getEnableI18n'
>;

export type GTConditionsUpdate = Pick<
  GTRouterState,
  'locale' | 'region' | 'enableI18n'
>;

export async function readGTRouterState(
  conditionStore: GTConditionSource
): Promise<GTRouterState> {
  const locale = conditionStore.getLocale();
  return {
    locale,
    region: conditionStore.getRegion(),
    enableI18n: conditionStore.getEnableI18n(),
    translations: await getTranslationsSnapshot(locale),
  };
}

type GTProvider<State extends GTRouterState> = ComponentType<
  State & { children: ReactNode; _syncConditions?: boolean }
>;

const subscribeToNothing = () => () => {};

/**
 * Hydrates a prerendered SPA shell with the state it was rendered with, then
 * re-renders with the visitor's state, remounting the app when their locale
 * differs. React renders the server snapshot while hydrating and re-renders
 * right after when the client snapshot differs. The provider's effects run
 * between the two renders, so it must not save the shell's locale to the
 * visitor's cookies.
 */
function ShellProvider<State extends GTRouterState>({
  Provider,
  shell,
  state,
  children,
}: {
  Provider: GTProvider<State>;
  shell: State;
  state: State;
  children: ReactNode;
}) {
  const current = useSyncExternalStore(
    subscribeToNothing,
    () => state,
    () => shell
  );
  return (
    <Provider
      {...current}
      // Output that does not read GT state, such as a <Link>'s href built
      // through the locale rewrite, would otherwise keep the shell's locale.
      key={current.locale}
      _syncConditions={current !== shell}
    >
      {children}
    </Provider>
  );
}

/**
 * Router Wrap that renders the GT provider once GT state is known, suspending
 * on loadState until then. Each entry passes its own provider and loader so
 * this module stays free of server- or browser-only imports.
 */
export function createGTRouterWrap<State extends GTRouterState>({
  Wrap: OriginalWrap = Fragment,
  Provider,
  loadState,
}: {
  Wrap?: ComponentType<{ children: ReactNode }>;
  Provider: GTProvider<State>;
  loadState: (conditions?: GTConditionsUpdate) => Promise<State>;
}) {
  let resolved: State | undefined;
  let loadedLocale: string | undefined;
  let shell: State | undefined;
  let failure: { error: unknown } | undefined;
  let pending: Promise<State> | undefined;
  let refreshSeq = 0;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const load = () =>
    (pending ??= loadState().then(
      (state) => {
        resolved = state;
        loadedLocale = state.locale;
        return state;
      },
      (error: unknown) => {
        failure = { error };
        throw error;
      }
    ));

  return {
    load,
    resolve(state: State) {
      resolved = state;
      loadedLocale = state.locale;
    },
    hydrateShell(state: State) {
      shell = state;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return resolved;
    },
    updateConditions(next: GTConditionsUpdate): Promise<void> {
      if (!resolved) return Promise.resolve();
      resolved = { ...resolved, ...next };
      notify();
      if (next.locale === loadedLocale) {
        return Promise.resolve();
      }
      loadedLocale = next.locale;
      const seq = ++refreshSeq;
      return loadState(next).then(
        (loaded) => {
          if (seq !== refreshSeq || !resolved) return;
          resolved = {
            ...loaded,
            locale: resolved.locale,
            region: resolved.region,
            enableI18n: resolved.enableI18n,
          };
          notify();
        },
        () => {
          if (seq === refreshSeq && loadedLocale === next.locale) {
            loadedLocale = undefined;
          }
        }
      );
    },
    Wrap: function GTRouterWrap({ children }: { children: ReactNode }) {
      // Throwing the pending promise suspends on React 18 and 19; use() is
      // React 19-only.
      if (failure) throw failure.error;
      if (!resolved) throw load();
      const state = resolved;
      return (
        <OriginalWrap>
          {shell ? (
            <ShellProvider Provider={Provider} shell={shell} state={state}>
              {children}
            </ShellProvider>
          ) : (
            <Provider {...state}>{children}</Provider>
          )}
        </OriginalWrap>
      );
    },
  };
}
