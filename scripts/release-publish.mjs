#!/usr/bin/env node

import { spawn } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5000;
// npm/cli#10078: fixed in @sigstore/sign 5.1.0, which npm does not bundle yet.
const REKOR_CONFLICT_PATTERN = /TLOG_CREATE_ENTRY_ERROR[^]*\(409\)/;

export function isRetryablePublishFailure(output) {
  // `changeset publish` lists each failed package as `<name>@<version>`, then `└ <code>: <message>`.
  const [, ...failures] = stripVTControlCharacters(output).split(/^└ /m);
  return (
    failures.length > 0 &&
    failures.every((failure) => REKOR_CONFLICT_PATTERN.test(failure))
  );
}

function runPublish() {
  const changesetBin = fileURLToPath(
    import.meta.resolve('@changesets/cli/bin.js')
  );

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [changesetBin, 'publish'], {
      stdio: ['inherit', 'pipe', 'pipe'],
    });

    let output = '';
    for (const stream of ['stdout', 'stderr']) {
      child[stream].setEncoding('utf8');
      child[stream].on('data', (text) => {
        output += text;
        process[stream].write(text);
      });
    }

    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

// A rerun publishes only what npm does not have yet and keeps the tags of earlier attempts.
export async function publishWithRetries({
  publish = runPublish,
  sleep = delay,
} = {}) {
  for (let attempt = 1; ; attempt++) {
    const { code, output } = await publish();
    if (
      code === 0 ||
      attempt === MAX_ATTEMPTS ||
      !isRetryablePublishFailure(output)
    ) {
      return code;
    }

    process.stderr.write(
      `changeset publish hit a Rekor 409 conflict on attempt ${attempt}/${MAX_ATTEMPTS}; retrying the remaining packages.\n`
    );
    await sleep(RETRY_DELAY_MS);
  }
}

const executedFile = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : undefined;
if (executedFile === import.meta.url) {
  process.exitCode = await publishWithRetries();
}
