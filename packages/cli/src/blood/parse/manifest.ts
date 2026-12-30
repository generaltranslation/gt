import fs from 'node:fs';
import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { literal, startsWith, tokenizeBlood } from './tokens.js';

export function manifestFields(file: string) {
  const tokens = tokenizeBlood(file, fs.readFileSync(file, 'utf8'));
  return tokens.find((token) => token.text === '{')?.body ?? [];
}

export function bloodSourceRoot() {
  const cwd = process.cwd();
  const file = path.join(cwd, 'package.blood');
  if (!fs.existsSync(file)) return cwd;
  const fields = manifestFields(file);
  const index = fields.findIndex((_, i) => startsWith(fields, i, 'src', ':'));
  if (index < 0) return cwd;
  const src = literal(fields[index + 2]);
  if (src && !path.isAbsolute(src) && !src.split(/[/\\]/).includes('..')) {
    let dir = cwd;
    for (const part of src.split(/[/\\]/)) {
      dir = path.join(dir, part);
      if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) break;
      if (dir === path.resolve(cwd, src)) return dir;
    }
  }
  throw new Error(
    createDiagnosticMessage({
      source: 'gt blood',
      severity: 'Error',
      whatHappened: 'Invalid src in package.blood',
      fix: 'Use a relative path to a directory inside the package without symbolic links',
    })
  );
}
