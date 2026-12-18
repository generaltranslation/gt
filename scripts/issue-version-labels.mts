import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

type Issue = {
  body: string | null;
  labels: { name: string }[];
};

type IssueEvent = {
  issue: { number: number };
  changes?: { body?: { from: string | null } };
};

const config: { fixed: string[][] } = JSON.parse(
  readFileSync(new URL('../.changeset/config.json', import.meta.url), 'utf8')
);
const packages = new Set(config.fixed.flat());
const v12 = 'v12';
const preV12 = 'pre-v12';

export function issueVersionLabels(body: string | null | undefined) {
  const intro = body?.split(/^#{1,6}\s/m, 1)[0];
  const field = intro
    ?.match(/^Affected packages:(.*)/ims)?.[1]
    ?.trim()
    .split(/\r?\n[ \t]*\r?\n/, 1)[0];
  if (field === undefined) return null;

  const labels = new Set<string>();
  for (const entry of field.split(/[\s,`]+/)) {
    const match =
      /^(.+)@v?(0|[1-9]\d*)\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(entry);
    if (!match?.[1] || !packages.has(match[1])) continue;
    const major = Number(match[2]);
    if (major === 12) labels.add(v12);
    if (major < 12) labels.add(preV12);
  }
  return labels;
}

export function issueLabelChanges(
  { body, labels }: Issue,
  previousBody: string | null | undefined
) {
  const wanted = issueVersionLabels(body);
  if (!wanted && !issueVersionLabels(previousBody)) return [];

  const current = new Set(labels.map(({ name }) => name));
  const changes = [];
  for (const label of [v12, preV12]) {
    const add = wanted?.has(label) ?? false;
    if (add !== current.has(label)) changes.push({ label, add });
  }
  return changes;
}

if (import.meta.main) {
  const event: IssueEvent = JSON.parse(readFileSync(0, 'utf8'));
  const route = `repos/${process.env.GITHUB_REPOSITORY}/issues/${event.issue.number}`;
  const issue: Issue = JSON.parse(
    execFileSync('gh', ['api', route], { encoding: 'utf8' })
  );
  for (const { label, add } of issueLabelChanges(
    issue,
    event.changes?.body?.from
  )) {
    if (add) {
      execFileSync('gh', ['api', `${route}/labels`, '-f', `labels[]=${label}`]);
    } else {
      execFileSync('gh', [
        'api',
        `${route}/labels/${label}`,
        '--method',
        'DELETE',
      ]);
    }
  }
}
