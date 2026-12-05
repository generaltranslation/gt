#!/usr/bin/env node

import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;
const NEW_TAG_PATTERN = /^\s*(?:🦋\s*)?New tag:\s+(\S+)\s*$/gm;
const PACKAGE_ERROR_PATTERN =
  /an error occurred while publishing (\S+?):\s*(.+)/g;
const REKOR_CONFLICT_PATTERN =
  /TLOG_CREATE_ENTRY_ERROR.*\(409\).*equivalent entry already exists in the transparency log/i;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 5000;
const DEFAULT_POLL_INTERVAL_MS = 2000;
const DEFAULT_VISIBILITY_TIMEOUT_MS = 30000;

export function stripAnsi(text) {
  return text.replace(ANSI_PATTERN, '');
}

function parsePackageTag(tag) {
  const separatorIndex = tag.lastIndexOf('@');
  if (separatorIndex <= 0 || separatorIndex === tag.length - 1) return null;
  return {
    tag,
    name: tag.slice(0, separatorIndex),
    version: tag.slice(separatorIndex + 1),
  };
}

export function extractPublishedTags(stdout) {
  const clean = stripAnsi(stdout);
  const seen = new Set();
  const tags = [];

  for (const match of clean.matchAll(NEW_TAG_PATTERN)) {
    const tag = match[1];
    if (!tag || seen.has(tag)) continue;

    const parsed = parsePackageTag(tag);
    if (!parsed) continue;

    seen.add(tag);
    tags.push(parsed);
  }

  return tags;
}

export function extractFailedPackages(output) {
  const clean = stripAnsi(output);
  const lines = clean.split(/\r?\n/);
  const failed = [];
  let inFailedSection = false;

  for (const line of lines) {
    if (!inFailedSection) {
      if (/packages failed to publish:\s*$/.test(line)) {
        inFailedSection = true;
      }
      continue;
    }

    const match = /^\s*(?:🦋\s*)?(\S+@\S+)\s*$/.exec(line);
    if (!match) break;

    const parsed = parsePackageTag(match[1]);
    if (parsed) failed.push(parsed.name);
  }

  return failed;
}

export function isRetryablePublishFailure(output) {
  const clean = stripAnsi(output);
  const packageErrors = [...clean.matchAll(PACKAGE_ERROR_PATTERN)];
  if (packageErrors.length === 0) return false;

  const rekorConflictPackages = new Set();
  for (const [, name, message] of packageErrors) {
    if (!REKOR_CONFLICT_PATTERN.test(message)) {
      return false;
    }
    rekorConflictPackages.add(name);
  }

  const failedPackages = extractFailedPackages(clean);
  for (const name of failedPackages) {
    if (!rekorConflictPackages.has(name)) {
      return false;
    }
  }

  return true;
}

export function isVersionInNpmInfo(rawStdout, version) {
  if (!rawStdout.trim()) return false;
  try {
    const info = JSON.parse(rawStdout);
    if (Array.isArray(info.versions)) {
      return info.versions.includes(version);
    }
    return info.versions === version || info.version === version;
  } catch {
    return false;
  }
}

async function defaultCheckPackage({ name, version }) {
  try {
    const { stdout } = await execFileAsync('npm', ['info', name, '--json'], {
      encoding: 'utf8',
    });
    return isVersionInNpmInfo(stdout, version);
  } catch {
    return false;
  }
}

export async function waitForPackagesOnNpm(
  packages,
  {
    checkPackage = defaultCheckPackage,
    sleep = delay,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    timeoutMs = DEFAULT_VISIBILITY_TIMEOUT_MS,
    now = Date.now,
  } = {}
) {
  if (packages.length === 0) return [];

  let pending = [...packages];
  const deadline = now() + timeoutMs;

  while (pending.length > 0) {
    const results = await Promise.all(
      pending.map(async (pkg) => ({
        pkg,
        visible: await checkPackage(pkg),
      }))
    );
    pending = results.filter(({ visible }) => !visible).map(({ pkg }) => pkg);

    if (pending.length === 0 || now() >= deadline) {
      return pending;
    }

    const remainingMs = deadline - now();
    await sleep(Math.min(pollIntervalMs, Math.max(0, remainingMs)));
  }

  return pending;
}

function defaultRunPublish(args) {
  const changesetBin = require.resolve('@changesets/cli/bin.js');

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [changesetBin, 'publish', ...args], {
      stdio: ['inherit', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      process.stdout.write(chunk);
    });

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      process.stderr.write(chunk);
    });

    child.on('error', reject);
    child.on('close', (code, signal) => {
      resolve({
        code: code ?? (signal ? 1 : 0),
        stdout,
        stderr,
      });
    });
  });
}

export async function publishWithRetries({
  args = [],
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  visibilityTimeoutMs = DEFAULT_VISIBILITY_TIMEOUT_MS,
  runPublish = defaultRunPublish,
  checkPackage = defaultCheckPackage,
  sleep = delay,
  now = Date.now,
  log = (message) => process.stderr.write(`${message}\n`),
} = {}) {
  let lastCode = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { code, stdout, stderr } = await runPublish(args);
    lastCode = code;

    if (code === 0) {
      return 0;
    }

    const combinedOutput = `${stdout}\n${stderr}`;
    if (attempt >= maxAttempts || !isRetryablePublishFailure(combinedOutput)) {
      return code;
    }

    // Retry transient Rekor 409 conflicts until npm ships @sigstore/sign >= 5.1.0.
    const publishedTags = extractPublishedTags(stdout);
    log(
      `changeset publish hit Rekor TLOG_CREATE_ENTRY_ERROR on attempt ${attempt}/${maxAttempts}; retrying remaining packages...`
    );

    if (publishedTags.length > 0) {
      const stillPending = await waitForPackagesOnNpm(publishedTags, {
        checkPackage,
        sleep,
        pollIntervalMs,
        timeoutMs: visibilityTimeoutMs,
        now,
      });
      if (stillPending.length > 0) {
        log(
          `Timed out waiting for npm info to show: ${stillPending.map(({ tag }) => tag).join(', ')}; aborting retry.`
        );
        return code;
      }
    }

    if (retryDelayMs > 0) {
      await sleep(retryDelayMs);
    }
  }

  return lastCode;
}

const executedFile = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : undefined;
if (executedFile === import.meta.url) {
  const configuredAttempts = Number.parseInt(
    process.env.RELEASE_PUBLISH_MAX_ATTEMPTS ?? '',
    10
  );
  const maxAttempts =
    Number.isFinite(configuredAttempts) && configuredAttempts > 0
      ? configuredAttempts
      : DEFAULT_MAX_ATTEMPTS;

  process.exitCode = await publishWithRetries({
    args: process.argv.slice(2),
    maxAttempts,
  });
}
