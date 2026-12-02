import { useSyncExternalStore, type ReactNode } from 'react';
import { createOrUpdateBrowserConditionStore } from 'gt-react';
import { getReadonlyConditionStore } from '@generaltranslation/react-core/pure';
import { GTProvider } from '../provider/GTProvider.client';
import {
  getRouterLocaleRewrite,
  replaceWithLocaleURL,
} from 'gt-tanstack-start/internal/localeRouting';
import { ensureInitialized } from '../setup/initializeGT.client';
import {
  createGTRouterWrap,
  readGTRouterState,
  type GTConditionSource,
} from './createGTRouterWrap';
import {
  resolveIntegrationOptions,
  type RouterIntegrationOptions,
} from './resolveIntegrationOptions';
import type {
  GTDehydratedRouterData,
  GTIntegrableRouter,
  GTRouterOptions,
  GTRouterState,
  SetupRouterGTIntegrationOptions,
} from './types';

const integratedRouters = new WeakSet<GTIntegrableRouter>();

/**
 * Wire GT into a TanStack Router instance: hydrates the server's locale and
 * translations before the first render and wraps the app in GTProvider. With
 * localeRouting, also rewrites locale prefixes so routes and links stay
 * locale-free.
 */
export function setupRouterGTIntegration(
  options: SetupRouterGTIntegrationOptions
): void {
  integrateRouter(resolveIntegrationOptions(options), {
    Provider: GTProvider,
    loadState: readGTRouterState,
  });
}

/**
 * @internal Wires GT into a router with the given provider and state, so the
 * `/compat` entry can add dictionaries to both.
 */
export function integrateRouter<State extends GTRouterState>(
  { router, localeRewrite }: RouterIntegrationOptions,
  {
    Provider,
    loadState,
  }: Pick<Parameters<typeof createGTRouterWrap<State>>[0], 'Provider'> & {
    loadState: (conditionStore: GTConditionSource) => Promise<State>;
  }
): void {
  if (integratedRouters.has(router)) return;
  integratedRouters.add(router);
  ensureInitialized();

  const { hydrate: originalHydrate } = router.options;
  // Installed now rather than in hydrate: Router parses the initial location
  // through the rewrite before hydrating.
  const rewrite = localeRewrite
    ? getRouterLocaleRewrite(router, () =>
        getReadonlyConditionStore().getLocale()
      )
    : undefined;
  const live =
    !rewrite &&
    typeof window !== 'undefined' &&
    typeof router.invalidate === 'function'
      ? (
          window as {
            __gtLive?: {
              o?: (fn: () => void) => () => void;
              l?: () => string | undefined;
              g?: () => boolean | undefined;
            };
          }
        ).__gtLive
      : undefined;

  function LiveRouterProvider(
    props: State & { children: ReactNode; _syncConditions?: boolean }
  ) {
    const current = useSyncExternalStore(
      gt.subscribe,
      gt.getSnapshot,
      () => props
    );
    const effective =
      props._syncConditions === false || current === undefined
        ? props
        : { ...props, ...current };
    return <Provider {...effective} />;
  }

  const gt = createGTRouterWrap({
    Wrap: router.options.Wrap,
    Provider: live?.o ? LiveRouterProvider : Provider,
    // The visitor's state, for client-only roots (ssr: false) and SPA shells.
    loadState: (conditions) =>
      loadState(
        conditions
          ? {
              getLocale: () => conditions.locale,
              getRegion: () => conditions.region,
              getEnableI18n: () => conditions.enableI18n,
            }
          : getReadonlyConditionStore()
      ),
  });
  const options: Partial<GTRouterOptions> = {
    // Apply the server's locale first, so the app's hydrate callback and the
    // links it builds see it.
    hydrate: async (dehydrated: GTDehydratedRouterData<State>) => {
      if (dehydrated?.gt?.shell) {
        const { shell: _shell, ...state } = dehydrated.gt;
        // The condition store keeps the visitor's locale. Their state loads
        // before hydration, so the provider never commits the shell's locale
        // to the locale cookie. A load failure is thrown from Wrap.
        // (TypeScript types a generic's rest as an Omit it cannot relate to State.)
        gt.hydrateShell(state as State);
        // A static host can't redirect to the visitor's locale like the
        // server does.
        if (rewrite) {
          replaceWithLocaleURL(router, getReadonlyConditionStore().getLocale());
        }
        await gt.load().catch(() => undefined);
      } else if (dehydrated?.gt) {
        const { locale, region, enableI18n } = dehydrated.gt;
        gt.resolve(dehydrated.gt);
        createOrUpdateBrowserConditionStore({ locale, region, enableI18n });
      }
      await originalHydrate?.(dehydrated);
    },
    Wrap: gt.Wrap,
  };
  if (rewrite) {
    options.rewrite = rewrite;
  } else if (live?.o) {
    live.o(() => {
      const store = getReadonlyConditionStore();
      void gt.updateConditions({
        locale: live.l?.() ?? store.getLocale(),
        region: store.getRegion(),
        enableI18n: live.g?.() ?? store.getEnableI18n(),
      });
      void router.invalidate?.();
    });
  }
  router.update(options);
}
