import { attribute, elements, textContent } from './html.mjs';

function renderedCanaries(html) {
  const canaries = {};
  for (const element of elements(html)) {
    const kind = attribute(element, 'data-bench-canary');
    if (kind !== undefined) (canaries[kind] ??= []).push(textContent(element));
  }
  return canaries;
}

export function checkCanaries({ html, expected, label }) {
  const rendered = renderedCanaries(html);
  return Object.entries(expected).map(([kind, value]) => ({
    label,
    kind,
    expected: value,
    found: (rendered[kind] ?? []).some((text) => text.includes(value)),
  }));
}

function localeProblem(lang, locale) {
  if (locale === undefined || lang?.toLowerCase() === locale.toLowerCase()) {
    return undefined;
  }
  return `served lang "${lang}", expected ${locale}`;
}

function servedProblem({ lang, locale, servedRoute, route }) {
  const wrongLocale = localeProblem(lang, locale);
  if (wrongLocale) return wrongLocale;
  if (route !== undefined && servedRoute !== route) {
    return `renders route "${servedRoute}", expected ${route}`;
  }
  return undefined;
}

export function middlewareEntry(scenario, side) {
  const entry = scenario.entry?.[side];
  if (!entry) return {};
  const redirects = entry.status >= 300 && entry.status < 400;
  if (!redirects && (entry.status < 200 || entry.status >= 300)) {
    return { problem: `${scenario.path} answers ${entry.status}` };
  }
  if (redirects && !entry.location?.startsWith('/')) {
    return {
      problem: `${scenario.path} redirects off-site to ${entry.location}`,
    };
  }
  const locale = scenario.entryLocale[side];
  const wrongPage = pageProblem({ ...entry.final, locale, route: '/' });
  if (wrongPage) {
    return {
      problem: `${scenario.path} ${redirects ? 'redirects to' : 'serves'} ${wrongPage}`,
    };
  }
  return { redirects, locale };
}

function mapsDefaultLocaleToRoot(pathConfig = {}, defaultLocale) {
  return Object.values(pathConfig).some((paths) =>
    typeof paths === 'string'
      ? paths === '/' || paths === ''
      : paths[defaultLocale] === '/'
  );
}

export function expectedEntryLocale(
  options,
  { defaultLocale, requestedLocale }
) {
  // Mirrors getLocaleFromRequest() (middleware-dir/utils.ts) and the localeRoutes fallback (createNextMiddleware.ts) for a cookie-free request to `/`.
  if (options.ignoreBrowserLocales) return defaultLocale;
  if (
    (options.enableSmartRouting ?? true) &&
    !options.prefixDefaultLocale &&
    mapsDefaultLocaleToRoot(options.pathConfig, defaultLocale)
  ) {
    return defaultLocale;
  }
  const routes = options.localeRoutes?.[requestedLocale];
  return routes && !routes.includes('/') ? defaultLocale : requestedLocale;
}

function scenarioFailure(scenario, side) {
  const entry = middlewareEntry(scenario, side);
  if (entry.problem) return `${scenario.name}: ${entry.problem}`;
  const wrongPage = servedProblem({
    lang: scenario.servedLang?.[side],
    locale: scenario.locale,
    servedRoute: scenario.servedRoute?.[side],
    route: scenario.route,
  });
  if (wrongPage) {
    const path = scenario.pathBySide?.[side] ?? scenario.path;
    return `${scenario.name}: ${path} ${wrongPage}`;
  }
  const { statuses, unexpectedCount } = scenario[side];
  if (!unexpectedCount) return undefined;
  const expectStatus =
    scenario.expectStatusBySide?.[side] ?? scenario.expectStatus;
  const total = Object.values(statuses).reduce((sum, count) => sum + count, 0);
  const unexpected = Object.keys(statuses).filter(
    (status) => Number(status) !== expectStatus
  );
  return `${scenario.name}: ${unexpectedCount} of ${total} responses had status ${unexpected.join(', ')}, expected ${expectStatus}`;
}

export function isScenarioFailed(scenario, side) {
  return scenarioFailure(scenario, side) !== undefined;
}

export function pageProblem(page) {
  if (page.status < 200 || page.status >= 300) {
    return `${page.path}: status ${page.status}`;
  }
  const wrongPage = servedProblem(page);
  if (wrongPage) return `${page.path}: ${wrongPage}`;
  if (page.translated === false) {
    return `${page.path}: layout canary is not in ${page.locale}`;
  }
  return undefined;
}

export function sideFailures(results, side) {
  return [
    ...Object.entries(results.html[side])
      .map(([name, page]) => [name, pageProblem(page)])
      .filter(([, problem]) => problem)
      .map(([name, problem]) => `${name} document ${problem}`),
    ...results.correctness[side].checks
      .filter((check) => !check.found)
      .map(
        (check) =>
          `missing ${[check.label, check.kind].filter(Boolean).join(' ')}`
      ),
    ...results.latency
      .map((scenario) => scenarioFailure(scenario, side))
      .filter(Boolean),
  ];
}
