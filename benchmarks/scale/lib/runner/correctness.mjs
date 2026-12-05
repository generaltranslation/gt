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

function scenarioFailure(scenario, side) {
  const { statuses, unexpectedCount } = scenario[side];
  if (!unexpectedCount) return undefined;
  const total = Object.values(statuses).reduce((sum, count) => sum + count, 0);
  const unexpected = Object.keys(statuses).filter(
    (status) => Number(status) !== scenario.expectStatus
  );
  return `${scenario.name}: ${unexpectedCount} of ${total} responses had status ${unexpected.join(', ')}, expected ${scenario.expectStatus}`;
}

export function isScenarioFailed(scenario, side) {
  return scenario[side].unexpectedCount > 0;
}

export function isOkStatus(status) {
  return status >= 200 && status < 300;
}

export function sideFailures(results, side) {
  return [
    ...Object.entries(results.html[side])
      .filter(([, page]) => !isOkStatus(page.status))
      .map(
        ([name, page]) => `${name} document ${page.path}: status ${page.status}`
      ),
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
