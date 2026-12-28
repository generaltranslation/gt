import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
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
  const files = new Set(
    settings.locales
      .map(
        (locale) =>
          resolveLocaleFiles(settings.files.placeholderPaths, locale).gt
      )
      .filter((name): name is string => !!name)
      .map((name) => path.resolve(name))
  );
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
  const watcher = fs.watch(
    process.cwd(),
    { recursive: true, signal },
    (_event, name) => {
      if (!name) return;
      const isSource =
        name.endsWith('.blood') &&
        path.basename(name) !== 'gt_generated.blood' &&
        !/(^|[/\\])(?:\.git|\.blood|node_modules|dist|build|vendor)(?:[/\\]|$)/.test(
          name
        );
      if (!isSource && !files.has(path.resolve(name))) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        void rebuild();
      }, 60);
    }
  );
  try {
    const closed = once(watcher, 'close');
    logger.step(
      'Watching Blood sources and translations. Restart after changing configuration.'
    );
    await rebuild();
    await closed;
  } finally {
    clearTimeout(timer);
    watcher.close();
  }
}
