import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function isBundleReportTarget({
  base,
  repository,
  token,
  fetchImpl = fetch,
}) {
  const [owner] = repository.split('/');
  const seen = new Set();
  let branch = base;
  while (branch !== 'main') {
    // A release PR from samsara is not a stack parent.
    if (branch === 'samsara' || seen.has(branch) || seen.size >= 10)
      return false;
    seen.add(branch);
    // Two matches are enough to reject an ambiguous parent without choosing a route.
    const query = new URLSearchParams({
      state: 'open',
      head: `${owner}:${branch}`,
      per_page: '2',
    });
    const response = await fetchImpl(
      `${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${repository}/pulls?${query}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.ok)
      throw new Error(
        `Stack lookup failed: GitHub returned ${response.status}`
      );
    const parents = await response.json();
    if (parents.length !== 1 || parents[0].head.repo?.full_name !== repository)
      return false;
    branch = parents[0].base.ref;
  }
  return true;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  const eligible = await isBundleReportTarget({
    base: process.argv[2],
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GH_TOKEN,
  });
  process.stdout.write(`${eligible}\n`);
}
