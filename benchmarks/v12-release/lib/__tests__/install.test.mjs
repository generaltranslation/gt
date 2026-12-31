import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ensureInstalls,
  isExactVersion,
  resolveConcreteSpecs,
  resolveSideSpecs,
} from '../install.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-bench-install-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('install helpers', () => {
  it('distinguishes exact semver versions from floating tags and ranges', () => {
    expect(isExactVersion('11.4.27')).toBe(true);
    expect(isExactVersion('12.0.0-samsara.23')).toBe(true);
    expect(isExactVersion('latest')).toBe(false);
    expect(isExactVersion('samsara')).toBe(false);
    expect(isExactVersion('^8.4.0')).toBe(false);
  });

  it('supports pinning stable compiler and CLI independently', () => {
    const { stable, v12 } = resolveSideSpecs({
      stableVersion: '11.4.27',
      stableCompilerVersion: '1.3.72',
      stableCliVersion: '2.29.1',
      v12Version: '12.0.0-samsara.23',
    });
    expect(stable).toEqual({
      'gt-react': '11.4.27',
      'gt-next': '11.4.27',
      '@generaltranslation/compiler': '1.3.72',
      gt: '2.29.1',
    });
    expect(v12).toEqual({
      'gt-react': '12.0.0-samsara.23',
      'gt-next': '12.0.0-samsara.23',
      '@generaltranslation/compiler': '12.0.0-samsara.23',
      gt: '12.0.0-samsara.23',
    });
  });

  it('resolves floating tags to concrete versions and reinstalls when a tag moves', () => {
    const workDir = makeTempDir();
    let samsaraTag = '12.0.0-samsara.22';
    const resolveVersion = (pkg, spec) => {
      if (spec === 'samsara') return samsaraTag;
      if (pkg === 'gt') return '2.29.1';
      if (pkg === '@generaltranslation/compiler') return '1.3.72';
      return '11.4.27';
    };

    const installCalls = [];
    const fakeInstall = (dir, spec) => {
      installCalls.push({ dir: path.basename(dir), gtReact: spec['gt-react'] });
      for (const [pkg, ver] of Object.entries(spec)) {
        const pkgDir = path.join(dir, 'node_modules', pkg);
        fs.mkdirSync(pkgDir, { recursive: true });
        fs.writeFileSync(
          path.join(pkgDir, 'package.json'),
          JSON.stringify({ name: pkg, version: ver })
        );
      }
      fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}\n');
    };

    const first = ensureInstalls(workDir, {
      needBrowser: false,
      resolveVersion,
      runInstall: fakeInstall,
    });
    expect(first.versions.v12['gt-react']).toBe('12.0.0-samsara.22');
    expect(installCalls).toHaveLength(2);

    // Same resolved versions reuse the existing install without reinstalling.
    ensureInstalls(workDir, {
      needBrowser: false,
      resolveVersion,
      runInstall: fakeInstall,
    });
    expect(installCalls).toHaveLength(2);

    // Moving the floating `samsara` tag invalidates only v12 and removes its stale lockfile.
    samsaraTag = '12.0.0-samsara.23';
    let lockRemovedBeforeInstall = false;
    const second = ensureInstalls(workDir, {
      needBrowser: false,
      resolveVersion,
      runInstall: (dir, spec) => {
        lockRemovedBeforeInstall = !fs.existsSync(
          path.join(dir, 'package-lock.json')
        );
        fakeInstall(dir, spec);
      },
    });
    expect(second.versions.v12['gt-react']).toBe('12.0.0-samsara.23');
    expect(installCalls).toHaveLength(3);
    expect(lockRemovedBeforeInstall).toBe(true);
  });

  it('keeps exact specs untouched without calling the resolver', () => {
    let calls = 0;
    const resolved = resolveConcreteSpecs(
      { 'gt-react': '11.4.27', gt: 'latest' },
      (_pkg, _spec) => {
        calls++;
        return '2.29.1';
      }
    );
    expect(resolved).toEqual({ 'gt-react': '11.4.27', gt: '2.29.1' });
    expect(calls).toBe(1);
  });
});
