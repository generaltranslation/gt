import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { generateCliCodebase } from '../generators.mjs';
import { median, percentile, round } from '../stats.mjs';

function detectCacheFlag(gtBin, cwd) {
  const res = spawnSync(gtBin, ['validate', '--help'], {
    cwd,
    encoding: 'utf8',
  });
  const help = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (help.includes('--extraction-cache')) return '--extraction-cache';
  if (help.includes('--experimental-extraction-cache')) {
    return '--experimental-extraction-cache';
  }
  return null;
}

export function parseTimeOutput(stderr, platform = process.platform) {
  const isMac = platform === 'darwin';
  if (isMac) {
    const realMatch = stderr.match(/([\d.]+)\s+real/);
    const userMatch = stderr.match(/([\d.]+)\s+user/);
    const sysMatch = stderr.match(/([\d.]+)\s+sys/);
    const rssMatch = stderr.match(/(\d+)\s+maximum resident set size/);
    const fpMatch = stderr.match(/(\d+)\s+peak memory footprint/);
    return {
      wallS: realMatch ? Number(realMatch[1]) : Number.NaN,
      cpuS:
        (userMatch ? Number(userMatch[1]) : 0) +
        (sysMatch ? Number(sysMatch[1]) : 0),
      rssMB: rssMatch ? Number(rssMatch[1]) / (1024 * 1024) : Number.NaN,
      footprintMB: fpMatch ? Number(fpMatch[1]) / (1024 * 1024) : Number.NaN,
    };
  }
  const wallMatch = stderr.match(
    /Elapsed \(wall clock\) time \([^)]*\):\s*([^\r\n]+)/
  );
  const userMatch = stderr.match(/User time \(seconds\):\s*([\d.]+)/);
  const sysMatch = stderr.match(/System time \(seconds\):\s*([\d.]+)/);
  const rssMatch = stderr.match(
    /Maximum resident set size \(kbytes\):\s*(\d+)/
  );
  let wallS = Number.NaN;
  if (wallMatch) {
    const parts = wallMatch[1].trim().split(':').map(Number);
    if (parts.every(Number.isFinite)) {
      if (parts.length === 3) {
        wallS = parts[0] * 3600 + parts[1] * 60 + parts[2];
      } else if (parts.length === 2) {
        wallS = parts[0] * 60 + parts[1];
      } else if (parts.length === 1) {
        wallS = parts[0];
      }
    }
  }
  return {
    wallS,
    cpuS:
      (userMatch ? Number(userMatch[1]) : 0) +
      (sysMatch ? Number(sysMatch[1]) : 0),
    rssMB: rssMatch ? Number(rssMatch[1]) / 1024 : Number.NaN,
    footprintMB: Number.NaN,
  };
}

function runTimedCli(cwd, gtBin, args) {
  const cleanEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('GT_')) cleanEnv[k] = v;
  }
  const timeFlag = process.platform === 'darwin' ? '-l' : '-v';
  const res = spawnSync('/usr/bin/time', [timeFlag, gtBin, ...args], {
    cwd,
    env: cleanEnv,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(
      `CLI failed (${gtBin} ${args.join(' ')}): exit ${res.status}\n${res.stdout}\n${res.stderr}`
    );
  }
  const parsed = parseTimeOutput(res.stderr || '');
  const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
  const foundMatch = combined.match(/Found\s+(\d+)\s+translatable/i);
  return {
    ...parsed,
    entriesFound: foundMatch ? Number(foundMatch[1]) : null,
  };
}

function writeCodebase(dir, files) {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, content] of files) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

export async function runCliTrack(ctx) {
  const trackDir = path.join(ctx.workDir, 'cli');
  const stableBin = path.join(ctx.stableDir, 'node_modules', '.bin', 'gt');
  const v12Bin = path.join(ctx.v12Dir, 'node_modules', '.bin', 'gt');
  let cacheFlag = null;
  const sizes = ctx.cliSizes;
  const rounds = ctx.cliRounds;

  const rssRows = [];
  const footprintRows = [];
  const cpuRows = [];
  const wallRows = [];
  let cachedByteIdenticalChecks = 0;

  for (const size of sizes) {
    const stableDir = path.join(trackDir, `stable-${size}`);
    const v12Dir = path.join(trackDir, `v12-${size}`);
    const stableGen = generateCliCodebase(
      'stable',
      size,
      ctx.versions.stable['gt-next']
    );
    const v12Gen = generateCliCodebase(
      'v12',
      size,
      ctx.versions.v12['gt-next']
    );
    writeCodebase(stableDir, stableGen.files);
    writeCodebase(v12Dir, v12Gen.files);
    if (!cacheFlag) cacheFlag = detectCacheFlag(v12Bin, v12Dir);

    if (!v12Gen.editableFile) {
      throw new Error(
        `CLI fixture size ${size} produced no editable <h2> panel; pass a larger size via --cli-sizes.`
      );
    }
    const editablePath = path.join(v12Dir, v12Gen.editableFile);
    const origEditable = fs.readFileSync(editablePath, 'utf8');

    // Warm-up run on each side
    runTimedCli(stableDir, stableBin, ['validate']);
    runTimedCli(v12Dir, v12Bin, ['validate']);

    const buckets = {
      stable: [],
      v12: [],
      cacheFirst: [],
      cacheUnchanged: [],
      cacheEdit1: [],
    };

    for (let r = 0; r < rounds; r++) {
      const runStable = () =>
        buckets.stable.push(runTimedCli(stableDir, stableBin, ['validate']));
      const runV12 = () =>
        buckets.v12.push(runTimedCli(v12Dir, v12Bin, ['validate']));
      const runV12Cache = () => {
        if (!cacheFlag) return;
        const lockFile = path.join(v12Dir, 'gt-lock.json');
        fs.rmSync(lockFile, { force: true });
        buckets.cacheFirst.push(
          runTimedCli(v12Dir, v12Bin, ['validate', cacheFlag])
        );
        buckets.cacheUnchanged.push(
          runTimedCli(v12Dir, v12Bin, ['validate', cacheFlag])
        );

        const edited = origEditable.replace(
          /<h2>([^<]+)<\/h2>/,
          `<h2>Updated heading round ${r}</h2>`
        );
        fs.writeFileSync(editablePath, edited);
        buckets.cacheEdit1.push(
          runTimedCli(v12Dir, v12Bin, ['validate', cacheFlag])
        );

        fs.writeFileSync(editablePath, origEditable);
        fs.rmSync(lockFile, { force: true });
      };

      if (r % 2 === 0) {
        runStable();
        runV12();
        runV12Cache();
      } else {
        runV12Cache();
        runV12();
        runStable();
      }
    }

    if (cacheFlag) {
      // Seed en.json + gt-lock.json on the original fixture so the warm generate replays cached entries.
      const lockFile = path.join(v12Dir, 'gt-lock.json');
      const gtOutDir = path.join(v12Dir, 'public', '_gt');
      const enPath = path.join(gtOutDir, 'en.json');
      fs.writeFileSync(editablePath, origEditable);
      fs.rmSync(lockFile, { force: true });
      fs.rmSync(gtOutDir, { recursive: true, force: true });

      execFileSync(v12Bin, ['generate', cacheFlag], {
        cwd: v12Dir,
        stdio: 'ignore',
      });
      if (!fs.existsSync(enPath) || !fs.existsSync(lockFile)) {
        throw new Error(
          `Expected seed gt generate ${cacheFlag} to write public/_gt/en.json and gt-lock.json on ${size}-file app`
        );
      }
      const seedEn = fs.readFileSync(enPath, 'utf8');

      const parityHeading = `Parity edited heading ${size}`;
      const edited = origEditable.replace(
        /<h2>([^<]+)<\/h2>/,
        `<h2>${parityHeading}</h2>`
      );
      if (edited === origEditable) {
        throw new Error(
          `Failed to edit <h2> heading in ${v12Gen.editableFile}`
        );
      }
      fs.writeFileSync(editablePath, edited);

      execFileSync(v12Bin, ['generate', cacheFlag], {
        cwd: v12Dir,
        stdio: 'ignore',
      });
      const cachedEn = fs.readFileSync(enPath, 'utf8');
      if (!cachedEn.includes(parityHeading) || cachedEn === seedEn) {
        throw new Error(
          `Warm cached gt generate did not include edited heading "${parityHeading}" on ${size}-file app`
        );
      }

      fs.rmSync(lockFile, { force: true });
      fs.rmSync(enPath, { force: true });
      execFileSync(v12Bin, ['generate'], { cwd: v12Dir, stdio: 'ignore' });
      const fullEn = fs.readFileSync(enPath, 'utf8');
      if (cachedEn !== fullEn) {
        throw new Error(
          `Warm cached gt generate output diverged from full uncached output on ${size}-file app`
        );
      }
      cachedByteIdenticalChecks++;

      fs.writeFileSync(editablePath, origEditable);
      fs.rmSync(lockFile, { force: true });
      fs.rmSync(gtOutDir, { recursive: true, force: true });
    }

    const mk = (field, digits = 2) => ({
      label: `~${size.toLocaleString('en-US')} files`,
      stable: round(median(buckets.stable.map((x) => x[field])), digits),
      v12: round(median(buckets.v12.map((x) => x[field])), digits),
      'v12 + cache (unchanged)': cacheFlag
        ? round(median(buckets.cacheUnchanged.map((x) => x[field])), digits)
        : null,
      'v12 + cache (1 file edited)': cacheFlag
        ? round(median(buckets.cacheEdit1.map((x) => x[field])), digits)
        : null,
      'v12 + cache (first run)': cacheFlag
        ? round(median(buckets.cacheFirst.map((x) => x[field])), digits)
        : null,
      p90: {
        stable: round(
          percentile(
            buckets.stable.map((x) => x[field]),
            90
          ),
          digits
        ),
        v12: round(
          percentile(
            buckets.v12.map((x) => x[field]),
            90
          ),
          digits
        ),
      },
    });

    rssRows.push(mk('rssMB', 0));
    if (process.platform === 'darwin') {
      footprintRows.push(mk('footprintMB', 0));
    }
    cpuRows.push(mk('cpuS', 2));
    wallRows.push(mk('wallS', 2));
  }

  const columns = [
    'stable',
    'v12',
    'v12 + cache (unchanged)',
    'v12 + cache (1 file edited)',
    'v12 + cache (first run)',
  ];

  const metrics = [
    {
      id: 'cli-validate-rss',
      title: '`gt validate`: peak RSS memory (validates #3292)',
      unit: 'MB',
      columns,
      rows: rssRows,
      notes: `Median over ${rounds} interleaved offline rounds via /usr/bin/time. Cache flag used: ${cacheFlag || 'none'}.`,
    },
    ...(footprintRows.length
      ? [
          {
            id: 'cli-validate-footprint',
            title: '`gt validate`: peak memory footprint (macOS)',
            unit: 'MB',
            columns,
            rows: footprintRows,
            notes: 'macOS /usr/bin/time -l peak memory footprint.',
          },
        ]
      : []),
    {
      id: 'cli-validate-cpu',
      title: '`gt validate`: CPU time (user + sys)',
      unit: 's',
      columns,
      rows: cpuRows,
      notes: 'Total CPU seconds across main thread and scan worker threads.',
    },
    {
      id: 'cli-validate-wall',
      title: '`gt validate`: wall time',
      unit: 's',
      columns,
      rows: wallRows,
      notes:
        'Wall-clock seconds (more sensitive to machine load than CPU and RSS).',
    },
  ];

  return {
    track: 'cli',
    title: 'CLI offline extraction memory, CPU, and incremental cache',
    metrics,
    caveats: [
      `Cache flag detected on installed v12 CLI: ${cacheFlag || 'unavailable'} (graduated to --extraction-cache in PR #3368).`,
      `Verified byte-identical cached vs full gt generate output on ${cachedByteIdenticalChecks} size(s).`,
      'First run with extraction cache costs extra time/memory while writing gt-lock.json; subsequent unchanged and 1-file-edited runs skip unchanged files.',
    ],
  };
}
