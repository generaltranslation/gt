import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import fg from 'fast-glob';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { logErrorAndExit } from '../../console/logging.js';
import { logger } from '../../console/logger.js';
import { resolveLocaleFiles } from '../../fs/config/parseFilesConfig.js';
import type { Settings } from '../../types/index.js';
import { compileBlood } from './compile.js';

// Compile the latest snapshot after an editor save. Serialize builds even if
// a second file changes while the extractor is reading the first batch.
export async function watchBlood(
  settings: Settings,
  strict = false,
  signal?: AbortSignal
) {
  const cwd = process.cwd();
  for (const { base } of fg.generateTasks(settings.src ?? [])) {
    const relative = path.relative(cwd, base);
    if (
      relative === '..' ||
      relative.startsWith('..' + path.sep) ||
      path.isAbsolute(relative)
    ) {
      return logErrorAndExit(
        createDiagnosticMessage({
          source: 'gt blood',
          severity: 'Error',
          whatHappened:
            '--watch cannot track src paths outside the app directory',
          fix: 'Use sources inside the app or run gt blood without --watch',
        })
      );
    }
  }
  const files = new Set(
    settings.locales
      .map(
        (locale) =>
          resolveLocaleFiles(settings.files.placeholderPaths, locale).gt
      )
      .filter((name): name is string => !!name)
      .map((name) => path.resolve(name))
  );
  const sharedCatalogs = [...files].filter((file) => {
    const relative = path.relative(cwd, file);
    return path.isAbsolute(relative) || relative.startsWith('..' + path.sep);
  });
  let pending = false;
  let building = false;
  let timer: NodeJS.Timeout | undefined;
  async function rebuild() {
    pending = true;
    if (building) return;
    building = true;
    try {
      while (pending && !signal?.aborted) {
        pending = false;
        await compileBlood(settings, { strict, watch: true });
      }
    } finally {
      building = false;
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void rebuild();
    }, 60);
  }
  function onSharedCatalog(current: fs.Stats, previous: fs.Stats) {
    // watchFile reports a missing file at startup with two empty stat records.
    if (current.nlink || previous.nlink) schedule();
  }
  const watcher = fs.watch(cwd, { recursive: true, signal }, (_event, name) => {
    if (!name) return;
    const isSource =
      name.endsWith('.blood') &&
      path.basename(name) !== 'gt_generated.blood' &&
      !/(^|[/\\])(?:\.git|\.blood|node_modules|dist|build|vendor)(?:[/\\]|$)/.test(
        name
      );
    if (isSource || files.has(path.resolve(cwd, name))) schedule();
  });
  try {
    // A shared directory may not exist until the first download.
    for (const file of sharedCatalogs)
      fs.watchFile(file, { interval: 200 }, onSharedCatalog);
    const closed = once(watcher, 'close');
    logger.step(
      'Watching Blood sources and translations. Restart after changing configuration.'
    );
    await rebuild();
    await closed;
  } finally {
    clearTimeout(timer);
    for (const file of sharedCatalogs) fs.unwatchFile(file, onSharedCatalog);
    watcher.close();
  }
}
