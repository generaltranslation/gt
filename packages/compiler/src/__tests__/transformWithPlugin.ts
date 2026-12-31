import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { onTestFinished, vi } from 'vitest';
import type {
  TransformResult,
  UnpluginBuildContext,
  UnpluginContext,
  UnpluginOptions,
} from 'unplugin';
import gtUnplugin from '../index';
import type { GTUnpluginOptions } from '../index';

function createTestContext(): UnpluginBuildContext & UnpluginContext {
  return {
    addWatchFile() {},
    emitFile() {},
    getWatchFiles() {
      return [];
    },
    parse() {
      throw new Error('parse is not implemented in this test context');
    },
    warn() {},
    error(message: unknown) {
      throw new Error(String(message));
    },
  } as UnpluginBuildContext & UnpluginContext;
}

/** The transform of a raw plugin, which is a hook object so that it can ask to run first. */
export function transformOf(plugin: {
  transform?: UnpluginOptions['transform'];
}) {
  const hook = plugin.transform;
  const handler = typeof hook === 'function' ? hook : hook?.handler;
  if (!handler) throw new Error('Expected the plugin to have a transform');
  return handler;
}

/**
 * Runs code through the real unplugin transform, from a temporary project
 * directory removed when the test finishes.
 */
export async function transformWithPlugin(
  options: GTUnpluginOptions | undefined,
  code: string
): Promise<string | null> {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-compiler-'));
  onTestFinished(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
  const plugin = (() => {
    try {
      return gtUnplugin.raw(options, { framework: 'vite' });
    } finally {
      cwdSpy.mockRestore();
      warnSpy.mockRestore();
    }
  })();

  const transform = transformOf(plugin);

  const result: TransformResult = await transform.call(
    createTestContext(),
    code,
    path.join(cwd, 'App.tsx')
  );
  if (!result) return null;
  return typeof result === 'string' ? result : result.code;
}
