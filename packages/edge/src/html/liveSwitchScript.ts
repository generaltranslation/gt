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
  options: {
    defaultLocale?: string;
    cspNonce?: string;
    staticSlots?: boolean;
    staticDocument?: boolean;
    cookieName?: string;
    enableI18nCookieName?: string | null;
  } = {}
): string {
  const defaultLocale = options.defaultLocale ?? locale;
  const switchPath = options.staticSlots ? '' : config.switchPath;
  const staticDocument = Boolean(options.staticDocument);
  const cookieName = options.cookieName ?? '';
  const enableI18nCookieName = options.enableI18nCookieName ?? '';
  const openTag =
    options.cspNonce !== undefined && options.cspNonce !== ''
      ? `<script nonce="${escapeAttr(options.cspNonce)}">`
      : '<script>';
  const body =
    '((w,K,def,init,sw,sl,mb,st,locCk,enCk)=>{' +
    'const reg=Object.create(null),cache=Object.create(null),infl=Object.create(null),subs=new Set(),hooks=new Set(),' +
    'enc=encodeURIComponent,has=Object.prototype.hasOwnProperty,' +
    'readCk=(c,n)=>{if(!c||!n)return;const ps=c.split(";");for(let i=0;i<ps.length;i++){const p=ps[i].trim();if(p.startsWith(n+"="))return p.slice(n.length+1);}},' +
    'ck=w.document&&typeof w.document.cookie==="string"?w.document.cookie:"",' +
    'off=!!enCk&&readCk(ck,enCk)==="false";' +
    'let cur=off?def:init,al=cur,sel=init,ver=0,seq=0,switched,en=off?false:undefined,batch=!!sw;' +
    'if(off){' +
    'const raw=locCk?readCk(ck,locCk):undefined;' +
    'if(raw!==undefined){try{const dec=decodeURIComponent(raw);if(dec){sel=dec;if(st)w.__gtL=dec;}}catch{}}' +
    'else if(st&&typeof w.__gtL==="string"&&w.__gtL)sel=w.__gtL;' +
    'if(w.document&&w.document.documentElement)w.document.documentElement.lang=def;' +
    '}else if(st){' +
    'if(locCk&&w.document)w.document.cookie=locCk+"="+enc(init)+";path=/;SameSite=Lax";' +
    'w.__gtL=init;' +
    '}' +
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
    'M.i=(load,ids)=>{const step=n=>{if(cur===init)return load();const t=cur;return ensure(t,ids).then(()=>{if(cur===t)return load();if(n<4)return step(n+1);throw new Error("slot switch");},err=>{if(cur!==t&&n<4)return step(n+1);throw err;});};return step(0);};' +
    'const go=(nextSlot,nextSel,nextEn,setSw,runH)=>{' +
    'const tok=++seq;cur=nextSlot;sel=nextSel;const ids=Object.keys(reg);' +
    'const done=()=>{' +
    'if(tok!==seq)return;' +
    'const c=cache[nextSlot];' +
    'for(let i=0;i<ids.length;i++){const next=c&&c[ids[i]],list=reg[ids[i]];if(!Array.isArray(next)){reload();return;}for(let j=0;j<list.length;j++){if(next.length!==list[j].s.length){reload();return;}}}' +
    'for(let i=0;i<ids.length;i++){const next=c[ids[i]],list=reg[ids[i]];for(let j=0;j<list.length;j++){if(list[j].l!==nextSlot){copy(list[j].s,next);list[j].l=nextSlot;}}}' +
    'al=nextSlot;' +
    'if(w.document&&w.document.documentElement)w.document.documentElement.lang=nextSlot;' +
    'if(nextEn!==undefined)en=nextEn;' +
    'if(setSw||(nextEn!==false&&nextSel!==init))switched=nextSel;' +
    'emit();if(runH)runHooks();' +
    '};' +
    'let ready=true;const c=cache[nextSlot];' +
    'for(let i=0;i<ids.length;i++){if(!c||!c[ids[i]]){ready=false;break;}}' +
    'if(ready){done();return Promise.resolve();}' +
    'return ensure(nextSlot,ids).then(done,()=>{if(tok===seq)reload();});' +
    '},' +
    's=nextLoc=>go(en===false?def:nextLoc,nextLoc,en,true,true),' +
    'e=enabled=>{const nextEn=Boolean(enabled);return go(nextEn?sel:def,sel,nextEn,false,false);},' +
    'r=state=>{if(!state)return;const nextEn=state.enableI18n!==undefined?Boolean(state.enableI18n):en,hasLoc=typeof state.locale==="string"&&state.locale!=="",nextSel=hasLoc?state.locale:sel;return go(nextEn===false?def:nextSel,nextSel,nextEn,hasLoc,true);};' +
    'w[K]=M;' +
    'w.__gtLive={' +
    's,' +
    'e,' +
    'r,' +
    'o:f=>{hooks.add(f);return()=>{hooks.delete(f);};},' +
    'u:f=>{subs.add(f);return()=>{subs.delete(f);};},' +
    'v:()=>ver,' +
    'l:()=>switched,' +
    'g:()=>en,' +
    'c:()=>al' +
    '};' +
    'w.__gtR=st=>w.__gtLive.r(st);' +
    `})(window,${safeJson(config.callee)},${safeJson(defaultLocale)},${safeJson(locale)},${safeJson(switchPath)},${safeJson(config.slotsPrefix)},${safeJson(config.maxBatch)},${staticDocument ? '1' : '0'},${safeJson(cookieName)},${safeJson(enableI18nCookieName)});`;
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

const JS_MIME_TYPES = new Set([
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
]);

function isExecutableScriptType(type: string | undefined): boolean {
  if (type === undefined) return true;
  const semicolon = type.indexOf(';');
  const essence = (semicolon === -1 ? type : type.slice(0, semicolon))
    .trim()
    .toLowerCase();
  return essence === '' || essence === 'module' || JS_MIME_TYPES.has(essence);
}

type OpenTag = {
  tagName: string;
  endPos: number;
  nonce: string | undefined;
  hasSrc: boolean;
  isExecutable: boolean;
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
  let hasSrc = false;
  let scriptType: string | undefined;

  while (index < html.length) {
    while (
      index < html.length &&
      (isWhitespace(html.charCodeAt(index)) || html.charCodeAt(index) === SLASH)
    ) {
      index++;
    }
    if (index >= html.length) return null;
    if (html.charCodeAt(index) === GREATER_THAN) {
      return {
        tagName,
        endPos: index,
        nonce,
        hasSrc,
        isExecutable:
          tagName === 'script' && isExecutableScriptType(scriptType),
      };
    }
    const attrStart = index;
    while (index < html.length && !isAttrNameEnd(html.charCodeAt(index))) {
      index++;
    }
    if (index >= html.length) return null;
    const attrName = html.slice(attrStart, index).toLowerCase();
    if (tagName === 'script' && attrName === 'src') {
      hasSrc = true;
    }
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
    if (tagName === 'script') {
      if (attrName === 'nonce' && nonce === undefined && attrValue.length > 0) {
        nonce = decodeBasicEntities(attrValue);
      } else if (attrName === 'type' && scriptType === undefined) {
        scriptType = decodeBasicEntities(attrValue);
      }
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
):
  | { found: true; tagStart: number; endPos: number }
  | { found: false; nextCursor: number } {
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
        return { found: true, tagStart: lt, endPos: gt };
      }
    }
    index = lt + 1;
  }
  return { found: false, nextCursor: html.length };
}

/**
 * Injects the live-switch runtime script into streamed or whole HTML right
 * after `<head...>` (or before the first `<script>` when no `<head>` exists),
 * replacing an existing live-switch bootstrap if present and copying any CSP
 * `nonce` attribute when `explicitNonce` is omitted.
 */
export class LiveSwitchInjector {
  private done = false;
  private buffer = '';
  private cursor = 0;
  private headInsertPos = -1;
  private firstScriptPos = -1;
  private sawExecutableScript = false;
  private pendingScript: {
    start: number;
    bodyStart: number;
  } | null = null;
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
    if (
      this.sawExecutableScript &&
      this.pendingScript === null &&
      this.rawEndTag === null &&
      this.cursor === this.buffer.length
    ) {
      return this.flushResolved();
    }
    if (this.buffer.length >= MAX_INJECT_BUFFER) {
      return this.flushFallback();
    }
    return '';
  }

  end(): string {
    if (this.done) return '';
    const emitted = this.advance(true);
    if (emitted !== null) return emitted;
    return this.flushFallback();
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
        if (this.pendingScript !== null) {
          const pending = this.pendingScript;
          this.pendingScript = null;
          const body = this.buffer.slice(pending.bodyStart, result.tagStart);
          if (body.includes('__gtLive={')) {
            return this.flushReplacing(pending.start, result.endPos + 1);
          }
          if (this.firstScriptPos === -1) {
            this.firstScriptPos = pending.start;
          }
          this.sawExecutableScript = true;
          if (this.foundNonce !== undefined) {
            return this.flushResolved();
          }
          continue;
        }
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
        if (this.buffer.startsWith('<![CDATA[', lt)) {
          const close = this.buffer.indexOf(']]>', lt + 9);
          if (close === -1) {
            if (isEnd) this.cursor = this.buffer.length;
            return null;
          }
          this.cursor = close + 3;
          continue;
        }
        if (
          !isEnd &&
          lt + 9 > this.buffer.length &&
          '<![CDATA['.startsWith(this.buffer.slice(lt))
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
        if (
          closed.tagName === 'head' &&
          this.headInsertPos !== -1 &&
          this.foundNonce !== undefined
        ) {
          return this.flushResolved();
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
          continue;
        }
        if (opened.tagName === 'script') {
          if (this.foundNonce === undefined && opened.nonce !== undefined) {
            this.foundNonce = opened.nonce;
          }
          if (!opened.isExecutable) {
            this.cursor = opened.endPos + 1;
            this.rawEndTag = '</script';
            continue;
          }
          if (!opened.hasSrc) {
            this.pendingScript = {
              start: lt,
              bodyStart: opened.endPos + 1,
            };
            this.cursor = opened.endPos + 1;
            this.rawEndTag = '</script';
            continue;
          }
          if (this.firstScriptPos === -1) {
            this.firstScriptPos = lt;
          }
          this.sawExecutableScript = true;
          this.cursor = opened.endPos + 1;
          if (this.foundNonce !== undefined) {
            return this.flushResolved();
          }
          continue;
        }
        this.cursor = opened.endPos + 1;
        if (
          opened.tagName === 'style' ||
          opened.tagName === 'title' ||
          opened.tagName === 'textarea'
        ) {
          this.rawEndTag = `</${opened.tagName}`;
        }
        continue;
      }

      this.cursor = lt + 1;
    }
    return null;
  }

  private flushResolved(): string {
    if (this.headInsertPos !== -1) {
      return this.flushAt(this.headInsertPos);
    }
    if (this.firstScriptPos !== -1) {
      return this.flushAt(this.firstScriptPos);
    }
    return this.flushUnchanged();
  }

  private flushFallback(): string {
    if (this.headInsertPos !== -1) {
      return this.flushAt(this.headInsertPos);
    }
    if (this.firstScriptPos !== -1) {
      return this.flushAt(this.firstScriptPos);
    }
    if (this.pendingScript !== null) {
      return this.flushAt(this.pendingScript.start);
    }
    return this.flushUnchanged();
  }

  private flushAt(pos: number): string {
    const script = this.renderScript(this.foundNonce);
    const output = this.buffer.slice(0, pos) + script + this.buffer.slice(pos);
    this.buffer = '';
    this.done = true;
    return output;
  }

  private flushReplacing(start: number, end: number): string {
    const script = this.renderScript(this.foundNonce);
    const output =
      this.buffer.slice(0, start) + script + this.buffer.slice(end);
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
