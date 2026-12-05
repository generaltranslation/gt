const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
};

const SCRIPT = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const CANARY =
  /<([a-z][\w-]*)\b[^>]*\bdata-bench-canary="([^"]*)"[^>]*>([\s\S]*?)<\/\1\s*>/gi;

function textContent(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, (entity) => ENTITIES[entity]);
}

function renderedCanaries(html) {
  const canaries = {};
  for (const [, , kind, content] of html.replace(SCRIPT, '').matchAll(CANARY)) {
    (canaries[kind] ??= []).push(textContent(content));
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

export function sideFailures(results, side) {
  return [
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
