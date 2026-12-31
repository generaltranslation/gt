import zlib from 'node:zlib';

export function median(values) {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function percentile(values, p) {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  const index = Math.min(sorted.length - 1, Math.max(0, rank));
  return sorted[index];
}

export function round(value, digits = 3) {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function ratio(stable, v12) {
  if (!Number.isFinite(stable) || !Number.isFinite(v12) || v12 === 0) {
    return null;
  }
  return round(stable / v12, 2);
}

export function pctChange(stable, v12) {
  if (!Number.isFinite(stable) || !Number.isFinite(v12) || stable === 0) {
    return null;
  }
  return round(((v12 - stable) / stable) * 100, 1);
}

export function pairedDiffs(xs, ys) {
  const count = Math.min(xs.length, ys.length);
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(xs[i] - ys[i]);
  }
  return out;
}

export function measureBytes(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  const gzip = zlib.gzipSync(buf, { level: 9 }).length;
  const brotli = zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
  return { raw: buf.length, gzip, brotli };
}

export function addBytes(a, b) {
  return {
    raw: a.raw + b.raw,
    gzip: a.gzip + b.gzip,
    brotli: a.brotli + b.brotli,
  };
}

export function toKB(bytes, digits = 2) {
  return round(bytes / 1000, digits);
}

export function formatRatio(r) {
  if (r === null || !Number.isFinite(r)) return '—';
  return `${r.toFixed(r >= 10 ? 1 : 2)}×`;
}

export function formatPct(p) {
  if (p === null || !Number.isFinite(p)) return '—';
  const sign = p > 0 ? '+' : '';
  return `${sign}${p.toFixed(1)}%`;
}

export function renderMarkdownReport(report) {
  const lines = [
    '# GT v11 vs v12 Release Benchmarks',
    '',
    `- **Measured at:** ${report.measuredAt}`,
    `- **Machine:** ${report.machine}`,
    `- **Stable:** ${JSON.stringify(report.versions.stable)}`,
    `- **v12:** ${JSON.stringify(report.versions.v12)}`,
    '',
  ];

  for (const track of report.tracks) {
    lines.push(`## ${track.title} (\`${track.track}\`)`, '');
    for (const metric of track.metrics) {
      lines.push(`### ${metric.title} (${metric.unit})`, '');
      const cols = metric.columns;
      const showRatio = cols.includes('stable') && cols.includes('v12');
      const header = ['Scenario', ...cols];
      if (showRatio) header.push('stable / v12', 'change');
      lines.push(`| ${header.join(' | ')} |`);
      lines.push(
        `| ${header.map((_, i) => (i === 0 ? '---' : '---:')).join(' | ')} |`
      );

      for (const row of metric.rows) {
        const cells = [row.label];
        for (const col of cols) {
          const val = row[col];
          const p90 = row.p90?.[col];
          if (val === undefined || val === null) {
            cells.push('—');
          } else if (p90 !== undefined && p90 !== null) {
            cells.push(`${val} (p90 ${p90})`);
          } else {
            cells.push(String(val));
          }
        }
        if (showRatio) {
          cells.push(formatRatio(ratio(row.stable, row.v12)));
          cells.push(formatPct(pctChange(row.stable, row.v12)));
        }
        lines.push(`| ${cells.join(' | ')} |`);
      }
      if (metric.notes) {
        lines.push('', `> ${metric.notes}`);
      }
      lines.push('');
    }
    if (track.caveats?.length) {
      lines.push('**Caveats:**', '');
      for (const caveat of track.caveats) {
        lines.push(`- ${caveat}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}
