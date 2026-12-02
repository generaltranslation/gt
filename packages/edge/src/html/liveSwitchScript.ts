import { isWhitespace } from '../core/slashes.js';
import type { GTLiveSwitchConfig } from '../core/types.js';

const MAX_INJECT_BUFFER = 65536;
const GREATER_THAN = 62;
const SLASH = 47;
const EQUALS = 61;
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;
const EXCLAMATION = 33;
const QUESTION = 63;

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function decodeBasicEntities(value: string): string {
  if (!value.includes('&')) return value;
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/**
 * Builds the inline `<script>` that defines `window[callee]` and
 * `window.__gtLive` before any module chunk executes.
 */
export function renderLiveSwitchScript(
  config: GTLiveSwitchConfig,
  locale: string,
  options: { cspNonce?: string; staticSlots?: boolean } = {}
): string {
  const switchPath = options.staticSlots ? '' : config.switchPath;
  const openTag =
    options.cspNonce !== undefined && options.cspNonce !== ''
      ? `<script nonce="${escapeAttr(options.cspNonce)}">`
      : '<script>';
  const body =
    '((w,K,init,sw,sl,mb)=>{' +
    'const reg=Object.create(null),cache=Object.create(null),infl=Object.create(null),subs=new Set(),hooks=new Set(),' +
    'enc=encodeURIComponent,has=Object.prototype.hasOwnProperty;' +
    'let cur=init,ver=0,seq=0,switched,en,batch=!!sw;' +
    'const reload=()=>{if(w.location&&typeof w.location.reload==="function")w.location.reload();},' +
    'emit=()=>{ver++;subs.forEach(f=>f());},' +
    'runHooks=()=>{hooks.forEach(f=>{try{f();}catch{}});},' +
    'copy=(a,b)=>{for(let i=0;i<b.length;i++)a[i]=b[i];},' +
    'fetchOne=(loc,id)=>w.fetch(sl+"/"+enc(loc)+"/"+enc(id)+".json").then(r=>{if(!r.ok)throw new Error(String(r.status));return r.json();}).then(d=>{if(!Array.isArray(d))throw new Error("slots");(cache[loc]||(cache[loc]=Object.create(null)))[id]=d;}),' +
    'fetchBatch=(loc,ids)=>w.fetch(sw+"?locale="+enc(loc)+"&chunks="+ids.map(enc).join(",")).then(r=>{' +
    'if((r.status===404&&!(r.headers&&r.headers.get("x-gt-edge-error")))||r.status===405){batch=false;return Promise.all(ids.map(id=>fetchOne(loc,id))).then(()=>{});}' +
    'if(!r.ok)throw new Error(String(r.status));' +
    'return r.json().then(d=>{const m=d&&d.slots;if(!m||typeof m!=="object")throw new Error("slots");const c=cache[loc]||(cache[loc]=Object.create(null));for(let i=0;i<ids.length;i++){const id=ids[i];if(!has.call(m,id)||!Array.isArray(m[id]))throw new Error("slots");c[id]=m[id];}});' +
    '}),' +
    'ensure=(loc,ids)=>{' +
    'const c=cache[loc]||(cache[loc]=Object.create(null)),wait=[],miss=[],seen=Object.create(null);' +
    'for(let i=0;i<ids.length;i++){const id=ids[i];if(seen[id]||c[id])continue;seen[id]=1;const k=loc+"\\0"+id;if(infl[k])wait.push(infl[k]);else miss.push(id);}' +
    'if(miss.length){' +
    'if(batch){for(let i=0;i<miss.length;i+=mb){const part=miss.slice(i,i+mb),p=fetchBatch(loc,part).finally(()=>{for(let j=0;j<part.length;j++)delete infl[loc+"\\0"+part[j]];});for(let j=0;j<part.length;j++)infl[loc+"\\0"+part[j]]=p;wait.push(p);}}' +
    'else{for(let i=0;i<miss.length;i++){const id=miss[i],k=loc+"\\0"+id,p=fetchOne(loc,id).finally(()=>{delete infl[k];});infl[k]=p;wait.push(p);}}' +
    '}' +
    'return wait.length?Promise.all(wait).then(()=>{}):Promise.resolve();' +
    '},' +
    'apply=(loc,ids)=>{' +
    'const c=cache[loc];if(!c)return;' +
    'for(let i=0;i<ids.length;i++){const id=ids[i],next=c[id],list=reg[id];if(!Array.isArray(next)||!list)continue;for(let j=0;j<list.length;j++){const e=list[j];if(e.l===loc)continue;if(next.length!==e.s.length){reload();return;}copy(e.s,next);e.l=loc;}}' +
    '},' +
    'M=(id,loc,arr)=>{' +
    'const c=cache[loc]||(cache[loc]=Object.create(null));if(!c[id])c[id]=arr.slice();' +
    'const e={s:arr,l:loc};(reg[id]||(reg[id]=[])).push(e);' +
    'if(cur!==loc){' +
    'const t=cur,next=cache[t]&&cache[t][id];' +
    'if(Array.isArray(next)){if(next.length!==arr.length)reload();else{copy(arr,next);e.l=t;}}' +
    'else{ensure(t,[id]).then(()=>{if(cur!==t||e.l===t)return;const loaded=cache[t]&&cache[t][id];if(!Array.isArray(loaded)||loaded.length!==arr.length){reload();return;}copy(arr,loaded);e.l=t;emit();},()=>{if(cur===t)reload();});}' +
    '}' +
    'return arr;' +
    '};' +
    'M.i=(load,ids)=>{if(cur===init)return load();const t=cur;return Promise.all([load(),ensure(t,ids).catch(()=>{})]).then(([m])=>{if(cur===t)apply(t,ids);return m;});};' +
    'const s=nextLoc=>{' +
    'const tok=++seq;cur=nextLoc;const ids=Object.keys(reg);' +
    'return ensure(nextLoc,ids).then(()=>{' +
    'if(tok!==seq)return;' +
    'const c=cache[nextLoc];' +
    'for(let i=0;i<ids.length;i++){const next=c&&c[ids[i]],list=reg[ids[i]];if(!Array.isArray(next)){reload();return;}for(let j=0;j<list.length;j++){if(next.length!==list[j].s.length){reload();return;}}}' +
    'for(let i=0;i<ids.length;i++){const next=c[ids[i]],list=reg[ids[i]];for(let j=0;j<list.length;j++){if(list[j].l!==nextLoc){copy(list[j].s,next);list[j].l=nextLoc;}}}' +
    'if(w.document&&w.document.documentElement)w.document.documentElement.lang=nextLoc;' +
    'switched=nextLoc;emit();runHooks();' +
    '},()=>{if(tok===seq)reload();});' +
    '};' +
    'w[K]=M;' +
    'w.__gtLive={' +
    's,' +
    'e:enabled=>{en=enabled;emit();},' +
    'r:state=>{if(!state)return;if(state.enableI18n!==undefined)en=state.enableI18n;if(state.enableI18n!==false&&state.locale)return s(state.locale);seq++;emit();runHooks();},' +
    'o:f=>{hooks.add(f);return()=>{hooks.delete(f);};},' +
    'u:f=>{subs.add(f);return()=>{subs.delete(f);};},' +
    'v:()=>ver,' +
    'l:()=>switched,' +
    'g:()=>en' +
    '};' +
    `})(window,${safeJson(config.callee)},${safeJson(locale)},${safeJson(switchPath)},${safeJson(config.slotsPrefix)},${safeJson(config.maxBatch)});`;
  return `${openTag}${body}</script>`;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(code: number): boolean {
  return (
    isAsciiLetter(code) ||
    (code >= 48 && code <= 57) ||
    code === 45 ||
    code === 58
  );
}

function isAttrNameEnd(code: number): boolean {
  return (
    isWhitespace(code) ||
    code === EQUALS ||
    code === GREATER_THAN ||
    code === SLASH
  );
}

type OpenTag = {
  tagName: string;
  endPos: number;
  nonce: string | undefined;
};

function parseOpenTag(html: string, start: number): OpenTag | null {
  let index = start + 1;
  while (index < html.length && isTagNameChar(html.charCodeAt(index))) {
    index++;
  }
  if (index >= html.length) return null;
  const afterName = html.charCodeAt(index);
  const validBoundary =
    afterName === GREATER_THAN ||
    afterName === SLASH ||
    isWhitespace(afterName);
  const tagName = validBoundary
    ? html.slice(start + 1, index).toLowerCase()
    : '';
  let nonce: string | undefined;

  while (index < html.length) {
    while (
      index < html.length &&
      (isWhitespace(html.charCodeAt(index)) || html.charCodeAt(index) === SLASH)
    ) {
      index++;
    }
    if (index >= html.length) return null;
    if (html.charCodeAt(index) === GREATER_THAN) {
      return { tagName, endPos: index, nonce };
    }
    const attrStart = index;
    while (index < html.length && !isAttrNameEnd(html.charCodeAt(index))) {
      index++;
    }
    if (index >= html.length) return null;
    const attrName = html.slice(attrStart, index).toLowerCase();
    while (index < html.length && isWhitespace(html.charCodeAt(index))) {
      index++;
    }
    if (index >= html.length) return null;
    if (html.charCodeAt(index) !== EQUALS) continue;
    index++;
    while (index < html.length && isWhitespace(html.charCodeAt(index))) {
      index++;
    }
    if (index >= html.length) return null;
    const quote = html.charCodeAt(index);
    let attrValue: string;
    if (quote === DOUBLE_QUOTE || quote === SINGLE_QUOTE) {
      index++;
      const closeIndex = html.indexOf(
        quote === DOUBLE_QUOTE ? '"' : "'",
        index
      );
      if (closeIndex === -1) return null;
      attrValue = html.slice(index, closeIndex);
      index = closeIndex + 1;
    } else {
      const valueStart = index;
      while (
        index < html.length &&
        !isWhitespace(html.charCodeAt(index)) &&
        html.charCodeAt(index) !== GREATER_THAN
      ) {
        index++;
      }
      if (index >= html.length) return null;
      attrValue = html.slice(valueStart, index);
    }
    if (
      tagName === 'script' &&
      attrName === 'nonce' &&
      nonce === undefined &&
      attrValue.length > 0
    ) {
      nonce = decodeBasicEntities(attrValue);
    }
  }
  return null;
}

function parseCloseTag(
  html: string,
  start: number
): { tagName: string; endPos: number } | null {
  let index = start + 2;
  while (index < html.length && isTagNameChar(html.charCodeAt(index))) {
    index++;
  }
  if (index >= html.length) return null;
  const afterName = html.charCodeAt(index);
  const validBoundary = afterName === GREATER_THAN || isWhitespace(afterName);
  const tagName = validBoundary
    ? html.slice(start + 2, index).toLowerCase()
    : '';
  const gt = html.indexOf('>', index);
  if (gt === -1) return null;
  return { tagName, endPos: gt };
}

function findRawEndTag(
  html: string,
  from: number,
  tag: string
): { found: true; endPos: number } | { found: false; nextCursor: number } {
  const len = tag.length;
  let index = from;
  while (index < html.length) {
    const lt = html.indexOf('<', index);
    if (lt === -1) return { found: false, nextCursor: html.length };
    if (lt + len >= html.length) return { found: false, nextCursor: lt };
    if (html.slice(lt, lt + len).toLowerCase() === tag) {
      const delim = html.charCodeAt(lt + len);
      if (delim === GREATER_THAN || delim === SLASH || isWhitespace(delim)) {
        const gt = html.indexOf('>', lt + len);
        if (gt === -1) return { found: false, nextCursor: lt };
        return { found: true, endPos: gt };
      }
    }
    index = lt + 1;
  }
  return { found: false, nextCursor: html.length };
}

function scanBufferForScriptNonce(
  html: string,
  start: number
): string | undefined {
  let index = start;
  let rawEndTag: string | null = null;
  while (index < html.length) {
    if (rawEndTag !== null) {
      const found = findRawEndTag(html, index, rawEndTag);
      if (!found.found) return undefined;
      index = found.endPos + 1;
      rawEndTag = null;
      continue;
    }
    const lt = html.indexOf('<', index);
    if (lt === -1 || lt + 1 >= html.length) return undefined;
    const next = html.charCodeAt(lt + 1);
    if (html.startsWith('<!--', lt)) {
      const close = html.indexOf('-->', lt + 4);
      if (close === -1) return undefined;
      index = close + 3;
      continue;
    }
    if (next === EXCLAMATION || next === QUESTION) {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) return undefined;
      index = gt + 1;
      continue;
    }
    if (next === SLASH) {
      const closed = parseCloseTag(html, lt);
      if (closed === null) return undefined;
      index = closed.endPos + 1;
      continue;
    }
    if (isAsciiLetter(next)) {
      const opened = parseOpenTag(html, lt);
      if (opened === null) return undefined;
      if (opened.tagName === 'script' && opened.nonce !== undefined) {
        return opened.nonce;
      }
      index = opened.endPos + 1;
      if (
        opened.tagName === 'script' ||
        opened.tagName === 'style' ||
        opened.tagName === 'title'
      ) {
        rawEndTag = `</${opened.tagName}`;
      }
      continue;
    }
    index = lt + 1;
  }
  return undefined;
}

/**
 * Injects the live-switch runtime script into streamed or whole HTML right
 * after `<head...>` (or before the first `<script>` when no `<head>` exists),
 * copying any CSP `nonce` attribute when `explicitNonce` is omitted.
 */
export class LiveSwitchInjector {
  private done = false;
  private buffer = '';
  private cursor = 0;
  private headInsertPos = -1;
  private foundNonce: string | undefined;
  private rawEndTag: string | null = null;

  constructor(
    private readonly renderScript: (nonce: string | undefined) => string,
    explicitNonce?: string
  ) {
    this.foundNonce = explicitNonce !== '' ? explicitNonce : undefined;
  }

  write(text: string): string {
    if (text === '') return '';
    if (this.done) return text;
    this.buffer += text;
    const emitted = this.advance(false);
    if (emitted !== null) return emitted;
    if (this.buffer.length >= MAX_INJECT_BUFFER) {
      return this.headInsertPos !== -1
        ? this.flushAt(this.headInsertPos)
        : this.flushUnchanged();
    }
    return '';
  }

  end(): string {
    if (this.done) return '';
    const emitted = this.advance(true);
    if (emitted !== null) return emitted;
    return this.headInsertPos !== -1
      ? this.flushAt(this.headInsertPos)
      : this.flushUnchanged();
  }

  private advance(isEnd: boolean): string | null {
    while (!this.done) {
      if (this.rawEndTag !== null) {
        const result = findRawEndTag(this.buffer, this.cursor, this.rawEndTag);
        if (!result.found) {
          this.cursor = isEnd ? this.buffer.length : result.nextCursor;
          if (isEnd) this.rawEndTag = null;
          return null;
        }
        this.cursor = result.endPos + 1;
        this.rawEndTag = null;
        continue;
      }

      const lt = this.buffer.indexOf('<', this.cursor);
      if (lt === -1) {
        this.cursor = this.buffer.length;
        return null;
      }
      this.cursor = lt;
      if (lt + 1 >= this.buffer.length) {
        if (isEnd) this.cursor = this.buffer.length;
        return null;
      }

      const next = this.buffer.charCodeAt(lt + 1);
      if (next === EXCLAMATION) {
        if (this.buffer.startsWith('<!--', lt)) {
          const close = this.buffer.indexOf('-->', lt + 4);
          if (close === -1) {
            if (isEnd) this.cursor = this.buffer.length;
            return null;
          }
          this.cursor = close + 3;
          continue;
        }
        if (
          !isEnd &&
          lt + 4 > this.buffer.length &&
          '<!--'.startsWith(this.buffer.slice(lt))
        ) {
          return null;
        }
        const gt = this.buffer.indexOf('>', lt + 2);
        if (gt === -1) {
          if (isEnd) this.cursor = this.buffer.length;
          return null;
        }
        this.cursor = gt + 1;
        continue;
      }

      if (next === QUESTION) {
        const gt = this.buffer.indexOf('>', lt + 2);
        if (gt === -1) {
          if (isEnd) this.cursor = this.buffer.length;
          return null;
        }
        this.cursor = gt + 1;
        continue;
      }

      if (next === SLASH) {
        const closed = parseCloseTag(this.buffer, lt);
        if (closed === null) {
          if (isEnd) this.cursor = this.buffer.length;
          return null;
        }
        this.cursor = closed.endPos + 1;
        if (closed.tagName === 'head' && this.headInsertPos !== -1) {
          if (this.foundNonce === undefined) {
            this.foundNonce = scanBufferForScriptNonce(
              this.buffer,
              this.cursor
            );
          }
          return this.flushAt(this.headInsertPos);
        }
        continue;
      }

      if (isAsciiLetter(next)) {
        const opened = parseOpenTag(this.buffer, lt);
        if (opened === null) {
          if (isEnd) this.cursor = this.buffer.length;
          return null;
        }
        if (opened.tagName === 'head' && this.headInsertPos === -1) {
          this.headInsertPos = opened.endPos + 1;
          this.cursor = opened.endPos + 1;
          if (this.foundNonce !== undefined) {
            return this.flushAt(this.headInsertPos);
          }
          continue;
        }
        if (opened.tagName === 'script') {
          if (this.foundNonce === undefined && opened.nonce !== undefined) {
            this.foundNonce = opened.nonce;
          }
          if (this.headInsertPos !== -1) {
            if (this.foundNonce !== undefined) {
              return this.flushAt(this.headInsertPos);
            }
            this.cursor = opened.endPos + 1;
            this.rawEndTag = '</script';
            continue;
          }
          return this.flushAt(lt);
        }
        this.cursor = opened.endPos + 1;
        if (opened.tagName === 'style' || opened.tagName === 'title') {
          this.rawEndTag = `</${opened.tagName}`;
        }
        continue;
      }

      this.cursor = lt + 1;
    }
    return null;
  }

  private flushAt(pos: number): string {
    const script = this.renderScript(this.foundNonce);
    const output = this.buffer.slice(0, pos) + script + this.buffer.slice(pos);
    this.buffer = '';
    this.done = true;
    return output;
  }

  private flushUnchanged(): string {
    const output = this.buffer;
    this.buffer = '';
    this.done = true;
    return output;
  }
}
