import fs from 'node:fs';
import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  BloodSourceError,
  literal,
  startsWith,
  tokenizeBlood,
  type Token,
} from './tokens.js';

export function manifestFields(
  file: string,
  source = fs.readFileSync(file, 'utf8')
) {
  const tokens = tokenizeBlood(file, source);
  return tokens.find((token) => token.text === '{')?.body ?? [];
}

export function bloodSourcePlan() {
  const cwd = process.cwd();
  const file = path.join(cwd, 'package.blood');
  const fields = fs.existsSync(file) ? manifestFields(file) : [];
  const root = sourceRoot(cwd, fields);
  const specs = stringList(fields, 'unloaded', 'package.blood');
  const member =
    specs.length || fs.existsSync(path.join(cwd, 'workspace.blood'))
      ? workspaceMember(cwd)
      : '';
  const unloaded = specs.map((spec) =>
    packagePathspec(member ? '' : cwd, spec)
  );
  return {
    root,
    excludes(relative: string) {
      if (!member && relative === 'workspace.blood') return true;
      const file = relative.replaceAll(path.sep, '/');
      const name = member ? member + '/' + file : file;
      return unloaded.some((spec) => matchesBloodPath(spec, name));
    },
  };
}

function stringList(fields: Token[], key: string, file: string) {
  const index = fields.findIndex((_, i) => startsWith(fields, i, key, ':'));
  if (index < 0) return [];
  const list = fields[index + 2];
  if (list?.text === '[' && list.body) {
    const values = list.body
      .filter((token) => token.text !== ',')
      .map((token) => literal(token));
    if (values.every((value) => value !== undefined)) return values;
  }
  throw new BloodSourceError(
    createDiagnosticMessage({
      source: 'gt blood',
      severity: 'Error',
      whatHappened: `Invalid ${key} in ${file}`,
      fix: 'Use a list of literal paths or Blood patterns',
    })
  );
}

// A workspace member uses checkout-relative paths even when the CLI runs inside the member.
function workspaceMember(cwd: string) {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const file = path.join(dir, 'workspace.blood');
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
      const source = fs.readFileSync(file, 'utf8');
      // A module named workspace.blood can sit between a package and its workspace.
      if (
        /^\s*(?:\.\s*)?Workspace\s*\{/.test(
          source.replace(/^#!.*|\/\/[^\n]*/g, '')
        )
      ) {
        if (dir === cwd) return '';
        const fields = manifestFields(file, source);
        const members = stringList(fields, 'members', 'workspace.blood');
        const relative = path.relative(dir, cwd).replaceAll(path.sep, '/');
        return members.some((member) => covers(member, relative))
          ? relative
          : '';
      }
    }
    if (dir === path.dirname(dir) || fs.existsSync(path.join(dir, '.git')))
      return '';
  }
}

function covers(member: string, relative: string) {
  const pattern = path.posix.normalize(member).replace(/\/$/, '');
  if (pattern === relative) return true;
  const wildcard = path.posix.basename(pattern);
  if (wildcard !== '*' && wildcard !== '**') return false;
  const parent = path.posix.dirname(pattern);
  const prefix = parent === '.' ? '' : parent + '/';
  if (!relative.startsWith(prefix)) return false;
  const tail = relative.slice(prefix.length).split('/');
  return (
    (wildcard === '**' || tail.length === 1) &&
    tail.every((name) => !name.startsWith('.'))
  );
}

// A standalone package may prefix a path with its directory name unless it starts with "./".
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
  throw new BloodSourceError(
    createDiagnosticMessage({
      source: 'gt blood',
      severity: 'Error',
      whatHappened: 'Invalid src in package.blood',
      fix: 'Use a relative path to a directory inside the package without symbolic links',
    })
  );
}
