import { formatBytes, formatDelta } from '../src/format.ts';
import { gtBytes } from '../shared/summary.ts';
import type { Row } from '../shared/comparison.ts';

/** GitHub renders Mermaid even when no public image host is configured. */
export function diagram(rows: Row[]) {
  const clients = rows.filter((r) => r.kind === 'client');
  const lines = ['```mermaid', 'flowchart LR'];
  for (const [i, row] of clients.entries()) {
    const change = formatDelta(row.delta) ?? 'No net change';
    lines.push(
      `  app${i}["${row.example} · ${formatBytes(gtBytes(row.base))}"] -->|"${change}"| size${i}["${formatBytes(gtBytes(row.head))}"]`
    );
    if (row.delta)
      lines.push(
        `  style size${i} stroke:${row.delta > 0 ? '#cf3845' : '#0b8963'},stroke-width:3px`
      );
  }
  lines.push('```');
  return lines.join('\n');
}
