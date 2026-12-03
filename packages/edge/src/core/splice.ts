import {
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_MAX_HEADER_BYTES,
} from './constants.js';
import type { GTSpliceErrorCode, SpliceOptions } from './types.js';

const LINE_SEP = /[\u2028\u2029]/g;
const DECL_RE = /^(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=$/;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

export class GTSpliceError extends Error {
  readonly code: GTSpliceErrorCode;

  constructor(code: GTSpliceErrorCode, message: string) {
    super(message);
    this.name = 'GTSpliceError';
    this.code = code;
  }
}

const hasProto = (v: unknown): boolean =>
  v !== null &&
  typeof v === 'object' &&
  (Array.isArray(v)
    ? v.some(hasProto)
    : Object.hasOwn(v, '__proto__') || Object.values(v).some(hasProto));

export function parseSlotArray(
  headerJson: string,
  expectedSlots?: number
): { json: string; slots: unknown[] } {
  const trimmed = headerJson.trim();
  if (!trimmed) throw new GTSpliceError('invalid-replacement', 'Empty header.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new GTSpliceError('invalid-replacement', 'Invalid header JSON.');
  }
  if (!Array.isArray(parsed)) {
    throw new GTSpliceError('invalid-replacement', 'Header must be an array.');
  }
  if (hasProto(parsed)) {
    throw new GTSpliceError('invalid-replacement', 'Forbidden __proto__ key.');
  }
  if (expectedSlots !== undefined && parsed.length !== expectedSlots) {
    throw new GTSpliceError(
      'slot-count-mismatch',
      `Expected ${expectedSlots} slot(s), got ${parsed.length}.`
    );
  }
  const json = JSON.stringify(parsed).replace(LINE_SEP, (c) =>
    c === '\u2028' ? '\\u2028' : '\\u2029'
  );
  return { json, slots: parsed };
}

const isIdentStart = (c: number) =>
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 95 ||
  c === 36 ||
  c >= 0x80;
const isDigit = (c: number) => c >= 48 && c <= 57;
const isIdent = (c: number) => isIdentStart(c) || isDigit(c);
const isWs = (c: number) => c === 32 || (c >= 9 && c <= 13) || c === 0xfeff;
const isLineTerm = (c: number) =>
  c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const PAREN_EXPR_KW = new Set(['if', 'while', 'for', 'with']);
const BRACE_EXPR_KW = new Set(
  'return throw case delete void typeof yield await in instanceof of new'.split(
    ' '
  )
);
const REGEX_AFTER_KW = new Set(
  'return throw case delete void typeof yield await in instanceof of new else do'.split(
    ' '
  )
);

function skipString(s: string, start: number): number {
  const q = s.charCodeAt(start);
  for (let i = start + 1; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92) i++;
    else if (c === q) return i + 1;
    else if (c === 10 || c === 13) return -1;
  }
  return -1;
}

function skipComment(s: string, i: number): number {
  if (s.charCodeAt(i) !== 47) return i;
  const n = s.charCodeAt(i + 1);
  if (n === 47) {
    const nl = s.indexOf('\n', i + 2);
    return nl === -1 ? s.length : nl + 1;
  }
  if (n === 42) {
    const end = s.indexOf('*/', i + 2);
    return end === -1 ? -1 : end + 2;
  }
  return i;
}

function skipRegex(s: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92) {
      i++;
      if (i >= s.length || isLineTerm(s.charCodeAt(i))) return -1;
    } else if (isLineTerm(c)) {
      return -1;
    } else if (inClass) {
      if (c === 93) inClass = false;
    } else if (c === 91) {
      inClass = true;
    } else if (c === 47) {
      let cur = i + 1;
      while (cur < s.length && isIdent(s.charCodeAt(cur))) cur++;
      return cur;
    }
  }
  return -1;
}

type JsScanState = {
  canStartRegex: boolean;
  braceOpensExpr: boolean;
  prevWasDot: boolean;
  expectParenExpr: boolean;
  parenStack: boolean[];
  braceStack: boolean[];
};

const createScanState = (): JsScanState => ({
  canStartRegex: true,
  braceOpensExpr: false,
  prevWasDot: false,
  expectParenExpr: false,
  parenStack: [],
  braceStack: [],
});

function skipTemplate(s: string, start: number): number {
  for (let cur = start + 1; cur < s.length; ) {
    const ch = s.charCodeAt(cur);
    if (ch === 92) cur += 2;
    else if (ch === 96) return cur + 1;
    else if (ch === 36 && s.charCodeAt(cur + 1) === 123) {
      cur = skipTemplateExpr(s, cur + 2);
    } else cur++;
  }
  return s.length;
}

function setState(
  st: JsScanState,
  canStartRegex: boolean,
  braceOpensExpr = false,
  prevWasDot = false,
  expectParenExpr = false
) {
  st.canStartRegex = canStartRegex;
  st.braceOpensExpr = braceOpensExpr;
  st.prevWasDot = prevWasDot;
  st.expectParenExpr = expectParenExpr;
}

function stepJsToken(s: string, i: number, st: JsScanState): number {
  const c = s.charCodeAt(i);
  if (isWs(c)) return i + 1;
  const afterComment = skipComment(s, i);
  if (afterComment === -1 || afterComment !== i) return afterComment;
  if (c === 34 || c === 39) {
    setState(st, false);
    const next = skipString(s, i);
    return next === -1 ? i + 1 : next;
  }
  if (c === 96) {
    setState(st, false);
    return skipTemplate(s, i);
  }
  if (c === 47) {
    if (st.canStartRegex) {
      const next = skipRegex(s, i);
      if (next !== -1) {
        setState(st, false);
        return next;
      }
    }
    setState(st, true, true);
    return i + (s.charCodeAt(i + 1) === 61 ? 2 : 1);
  }
  if (isIdentStart(c)) {
    let end = i + 1;
    while (end < s.length && isIdent(s.charCodeAt(end))) end++;
    const word = s.slice(i, end);
    const isKw = !st.prevWasDot;
    setState(
      st,
      isKw && REGEX_AFTER_KW.has(word),
      isKw && BRACE_EXPR_KW.has(word),
      false,
      isKw && PAREN_EXPR_KW.has(word)
    );
    return end;
  }
  if (isDigit(c) || (c === 46 && isDigit(s.charCodeAt(i + 1)))) {
    let end = i + 1;
    while (
      end < s.length &&
      (isIdent(s.charCodeAt(end)) || s.charCodeAt(end) === 46)
    ) {
      end++;
    }
    setState(st, false);
    return end;
  }
  if (c === 40) {
    st.parenStack.push(st.expectParenExpr);
    setState(st, true, true);
    return i + 1;
  }
  if (c === 41) {
    setState(st, st.parenStack.pop() ?? false);
    return i + 1;
  }
  if (c === 123) {
    st.braceStack.push(st.braceOpensExpr);
    setState(st, true);
    return i + 1;
  }
  if (c === 125) {
    const isExpr = st.braceStack.pop() ?? false;
    setState(st, !isExpr);
    return i + 1;
  }
  if (c === 93) {
    setState(st, false);
    return i + 1;
  }
  if (c === 59) {
    setState(st, true);
    return i + 1;
  }
  if (c === 61 && s.charCodeAt(i + 1) === 62) {
    setState(st, true);
    return i + 2;
  }
  if (c === 46) {
    if (s.charCodeAt(i + 1) === 46 && s.charCodeAt(i + 2) === 46) {
      setState(st, true, true);
      return i + 3;
    }
    setState(st, false, false, true);
    return i + 1;
  }
  if ((c === 43 || c === 45) && s.charCodeAt(i + 1) === c) {
    setState(st, st.canStartRegex);
    return i + 2;
  }
  setState(st, true, true);
  return i + 1;
}

function skipTemplateExpr(s: string, start: number): number {
  const st = createScanState();
  let cur = start;
  for (let depth = 1; cur < s.length && depth > 0; ) {
    const c = s.charCodeAt(cur);
    if (c === 123) depth++;
    else if (c === 125) depth--;
    const next = stepJsToken(s, cur, st);
    if (next === -1) return s.length;
    cur = next;
  }
  return cur;
}

function skipWs(s: string, i: number): number {
  while (i < s.length) {
    if (isWs(s.charCodeAt(i))) i++;
    else {
      const after = skipComment(s, i);
      if (after === -1 || after === i) return after;
      i = after;
    }
  }
  return i;
}

function matchDecl(
  s: string,
  i: number,
  decl: string,
  parts: { kw: string; id: string } | null
): number {
  if (i > 0 && (isIdent(s.charCodeAt(i - 1)) || s.charCodeAt(i - 1) === 46))
    return -1;
  if (!parts) return s.startsWith(decl, i) ? i + decl.length : -1;
  if (!s.startsWith(parts.kw, i)) return -1;
  let cur = i + parts.kw.length;
  if (cur >= s.length || !isWs(s.charCodeAt(cur))) return -1;
  cur = skipWs(s, cur);
  if (cur === -1 || !s.startsWith(parts.id, cur)) return -1;
  cur += parts.id.length;
  if (cur < s.length && isIdent(s.charCodeAt(cur))) return -1;
  cur = skipWs(s, cur);
  return cur !== -1 && s.charCodeAt(cur) === 61 ? cur + 1 : -1;
}

function scanArray(s: string, start: number): number {
  if (s.charCodeAt(start) !== 91) return -1;
  for (let i = start, depth = 0; i < s.length; ) {
    const c = s.charCodeAt(i);
    if (c === 34 || c === 39) {
      const next = skipString(s, i);
      if (next === -1) return -1;
      i = next;
      continue;
    }
    const after = skipComment(s, i);
    if (after === -1) return -1;
    if (after !== i) i = after;
    else {
      if (c === 91) depth++;
      else if (c === 93 && --depth === 0) return i + 1;
      i++;
    }
  }
  return -1;
}

function expect(s: string, i: number, code: number): number {
  const cur = skipWs(s, i);
  if (cur === -1 || s.charCodeAt(cur) !== code) {
    throw new GTSpliceError('malformed-header', `Malformed header at ${i}.`);
  }
  return cur + 1;
}

function locateSlotArray(
  s: string,
  decl: string,
  callee: string,
  maxBytes: number
) {
  const m = DECL_RE.exec(decl.trim());
  const parts = m ? { kw: m[1], id: m[2] } : null;
  const limit = Math.min(s.length, maxBytes);
  const st = createScanState();

  for (let i = 0; i < limit; ) {
    const c = s.charCodeAt(i);
    if (
      !isWs(c) &&
      c !== 34 &&
      c !== 39 &&
      c !== 96 &&
      c !== 47 &&
      !st.prevWasDot
    ) {
      const eq = matchDecl(s, i, decl, parts);
      if (eq !== -1) {
        let cur = skipWs(s, eq);
        if (cur === -1)
          throw new GTSpliceError('malformed-header', 'Open comment.');
        let start = -1;
        let wrapped = false;
        if (s.charCodeAt(cur) === 91) {
          start = cur;
        } else if (
          s.startsWith(callee, cur) &&
          !isIdent(s.charCodeAt(cur + callee.length))
        ) {
          wrapped = true;
          cur = skipWs(s, expect(s, cur + callee.length, 40));
          const q = cur === -1 ? -1 : s.charCodeAt(cur);
          if (q !== 34 && q !== 39)
            throw new GTSpliceError('malformed-header', 'Expected chunk id.');
          const afterId = skipString(s, cur);
          if (afterId === -1)
            throw new GTSpliceError('malformed-header', 'Open chunk id.');
          start = skipWs(s, expect(s, afterId, 44));
          if (start === -1 || s.charCodeAt(start) !== 91) {
            throw new GTSpliceError('malformed-header', 'Expected slot array.');
          }
        } else {
          throw new GTSpliceError(
            'malformed-header',
            'Header has no slot array.'
          );
        }
        const end = scanArray(s, start);
        if (end === -1)
          throw new GTSpliceError(
            'malformed-header',
            'Unterminated slot array.'
          );
        const stmtEnd = wrapped ? expect(s, end, 41) : end;
        if (encoder.encode(s.slice(0, stmtEnd)).byteLength > maxBytes) {
          throw new GTSpliceError(
            'header-too-large',
            'Chunk header too large.'
          );
        }
        return { start, end };
      }
    }
    const next = stepJsToken(s, i, st);
    if (next === -1) break;
    i = next;
  }
  throw new GTSpliceError('missing-header', `Missing "${decl}" header.`);
}

export function spliceChunk(
  source: string | Uint8Array,
  headerJson: string,
  options: SpliceOptions = {}
): string {
  const text = typeof source === 'string' ? source : decoder.decode(source);
  const { json } = parseSlotArray(headerJson, options.expectedSlots);
  const { start, end } = locateSlotArray(
    text,
    options.declaration ?? DEFAULT_HEADER_DECLARATION,
    options.callee ?? DEFAULT_LIVE_SWITCH_CALLEE,
    options.maxHeaderBytes ?? DEFAULT_MAX_HEADER_BYTES
  );
  return `${text.slice(0, start)}${json}${text.slice(end)}`;
}
