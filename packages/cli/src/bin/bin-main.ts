#!/usr/bin/env node

import { launchCli } from './nativeBinary.js';

const exitCode = await launchCli({
  command: 'gt',
  launcherUrl: import.meta.url,
  runJsCli: () => import('../main.js'),
});
if (exitCode !== undefined) process.exit(exitCode);
