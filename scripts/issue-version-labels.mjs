import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const config = JSON.parse(
  readFileSync(new URL('../.changeset/config.json', import.meta.url), 'utf8')
);
const packages = new Set(config.fixed.flat());
const v12 = 'v12';
const preV12 = 'pre-v12';

export function issueVersionLabels(body) {
  const intro = body?.split(/^#{1,6}\s/m, 1)[0];
  const field = intro
    ?.match(/^Affected packages:(.*)/ims)?.[1]
    ?.trim()
    .split(/\r?\n[ \t]*\r?\n/, 1)[0];
  if (field === undefined) return null;

  const labels = new Set();
  for (const entry of field.split(/[\s,`]+/)) {
    const match =
      /^(.+)@v?(0|[1-9]\d*)\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(entry);
    if (!match || !packages.has(match[1])) continue;
    const major = Number(match[2]);
    if (major === 12) labels.add(v12);
    if (major < 12) labels.add(preV12);
  }
  return labels;
}

export function syncIssueLabels(route, request) {
  const { body, labels } = request(route);
  const wanted = issueVersionLabels(body);
  if (!wanted) return;

  const current = new Set(labels.map(({ name }) => name));
  for (const label of [v12, preV12]) {
    if (wanted.has(label) === current.has(label)) continue;
    if (wanted.has(label)) {
      request(`${route}/labels`, '-f', `labels[]=${label}`);
    } else {
      request(`${route}/labels/${label}`, '--method', 'DELETE');
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const route = `repos/${process.env.GITHUB_REPOSITORY}/issues/${process.env.ISSUE_NUMBER}`;
  syncIssueLabels(route, (...args) =>
    JSON.parse(execFileSync('gh', ['api', ...args], { encoding: 'utf8' }))
  );
}
