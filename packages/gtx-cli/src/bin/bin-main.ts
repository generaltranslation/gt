#!/usr/bin/env node

import { launchCli } from 'gt/bin/nativeBinary';

const exitCode = await launchCli({
  command: 'gtx-cli',
  launcherUrl: import.meta.url,
  runJsCli: () => import('../main.js'),
});
if (exitCode !== undefined) process.exit(exitCode);
