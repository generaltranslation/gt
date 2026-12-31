import fs from 'node:fs';
import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { literal, startsWith, tokenizeBlood, type Token } from './tokens.js';

export function manifestFields(file: string) {
  const tokens = tokenizeBlood(file, fs.readFileSync(file, 'utf8'));
  return tokens.find((token) => token.text === '{')?.body ?? [];
}

export function bloodSourcePlan() {
  const cwd = process.cwd();
  const file = path.join(cwd, 'package.blood');
  const fields = fs.existsSync(file) ? manifestFields(file) : [];
  const root = sourceRoot(cwd, fields);
  const index = fields.findIndex((_, i) =>
    startsWith(fields, i, 'unloaded', ':')
  );
  const unloaded: string[] = [];
  if (index >= 0) {
    const list = fields[index + 2];
    if (list?.text !== '[' || !list.body) throw invalidUnloaded();
    for (const token of list.body) {
      if (token.text === ',') continue;
      const spec = literal(token);
      if (spec === undefined) throw invalidUnloaded();
      unloaded.push(packagePathspec(cwd, spec));
    }
  }
  return {
    root,
    isUnloaded(relative: string) {
      const file = relative.replaceAll(path.sep, '/');
      return unloaded.some((spec) => matchesBloodPath(spec, file));
    },
  };
}

function invalidUnloaded() {
  return new Error(
    createDiagnosticMessage({
      source: 'gt blood',
      severity: 'Error',
      whatHappened: 'Invalid unloaded in package.blood',
      fix: 'Use a list of literal file paths, directory paths or Blood patterns',
    })
  );
}

// Blood allows workspace-relative paths prefixed by the package directory, unless the spec starts with ./.
function packagePathspec(cwd: string, spec: string) {
  const dir = cwd.replaceAll(path.sep, '/');
  let start = 0;
  if (!spec.startsWith('./')) {
    for (let i = spec.indexOf('/'); i > 0; i = spec.indexOf('/', i + 1)) {
      if (dir.endsWith('/' + spec.slice(0, i))) start = i + 1;
    }
  }
  return spec.slice(start).replace(/^(?:\.\/|\/)+/, '');
}

// Blood's * crosses slashes and a segment-aligned **/ can also match zero directories.
function matchesBloodPath(spec: string, file: string) {
  if (!spec.includes('*')) {
    const base = spec.endsWith('/') ? spec.slice(0, -1) : spec;
    return file === base || file.startsWith(base + '/');
  }
  let pattern = 0;
  let offset = 0;
  let resume = -1;
  let retry = 0;
  let directory = false;
  while (offset < file.length) {
    if (spec[pattern] === '*') {
      directory =
        (pattern === 0 || spec[pattern - 1] === '/') &&
        spec.startsWith('**/', pattern);
      pattern += directory ? 3 : 1;
      resume = pattern;
      retry = offset;
    } else if (spec[pattern] === file[offset]) {
      pattern++;
      offset++;
    } else {
      if (resume < 0) return false;
      if (directory) {
        retry = file.indexOf('/', retry);
        if (retry < 0) return false;
      }
      retry++;
      offset = retry;
      pattern = resume;
    }
  }
  return /^[*]*$/.test(spec.slice(pattern));
}

function sourceRoot(cwd: string, fields: Token[]) {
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
