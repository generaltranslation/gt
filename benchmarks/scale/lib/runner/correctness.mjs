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

function scenarioFailure(scenario, side) {
  const wrongLocale = localeProblem(
    scenario.servedLang?.[side],
    scenario.locale
  );
  if (wrongLocale) {
    const path = scenario.pathBySide?.[side] ?? scenario.path;
    return `${scenario.name}: ${path} ${wrongLocale}`;
  }
  const { statuses, unexpectedCount } = scenario[side];
  if (!unexpectedCount) return undefined;
  const total = Object.values(statuses).reduce((sum, count) => sum + count, 0);
  const unexpected = Object.keys(statuses).filter(
    (status) => Number(status) !== scenario.expectStatus
  );
  return `${scenario.name}: ${unexpectedCount} of ${total} responses had status ${unexpected.join(', ')}, expected ${scenario.expectStatus}`;
}

export function isScenarioFailed(scenario, side) {
  return scenarioFailure(scenario, side) !== undefined;
}

export function pageProblem(page) {
  if (page.status < 200 || page.status >= 300) {
    return `${page.path}: status ${page.status}`;
  }
  const wrongLocale = localeProblem(page.lang, page.locale);
  if (wrongLocale) return `${page.path}: ${wrongLocale}`;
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
