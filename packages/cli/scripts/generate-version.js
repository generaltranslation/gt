#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Read package.json
const packageJsonPath = join(__dirname, '..', 'package.json');
const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));

// A preview build has no release tag, so install the SDK from the checkout that built the CLI.
const root = join(__dirname, '../../..');
const bloodRevision = existsSync(join(root, '.git'))
  ? execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
  : undefined;
const tsContent = `// This file is auto-generated. Do not edit manually.
export const PACKAGE_VERSION = '${packageJson.version}';
export const BLOOD_SDK_REVISION: string | undefined = ${JSON.stringify(bloodRevision)};
`;

// Write to src/generated/version.ts
const outputPath = join(__dirname, '..', 'src', 'generated', 'version.ts');
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, tsContent, 'utf8');
