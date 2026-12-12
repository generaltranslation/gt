import { isRecord } from './json.ts';

export function docsVersions(json: string, metadata: string[]) {
  const config: unknown = JSON.parse(json);
  if (
    !isRecord(config) ||
    typeof config.stable !== 'number' ||
    !Number.isSafeInteger(config.stable) ||
    config.stable < 1
  ) {
    throw new Error(
      'versions.json must specify a positive integer stable major.'
    );
  }
  const stable = 'v' + config.stable;
  const roots = new Set<string>();
  const sections = new Set<string>();
  for (const path of metadata) {
    const match = /^(.+)\/v[1-9]\d*\/meta\.json$/.exec(path);
    if (!match) continue;
    roots.add(path.slice(0, -'/meta.json'.length));
    sections.add(match[1]!); // The pattern captures the parent section.
  }
  if (![...sections].some((section) => roots.has(section + '/' + stable))) {
    throw new Error(
      'No SDK folder for stable ' + stable + ' in versions.json.'
    );
  }
  return { stable, roots, sections };
}
