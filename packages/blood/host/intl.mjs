// The `gt` imports of a Blood WebAssembly module, formatted with Intl.
// Pass `formatIcu` from @generaltranslation/icu/parser, which reads ICU skeletons.

const NUMBER_STYLES = {
  decimal: '.### rounding-mode-half-up',
  integer: 'precision-integer rounding-mode-half-up',
  percent: 'percent scale/100 precision-integer rounding-mode-half-up',
};
const UNITS = /^(year|quarter|month|week|day|hour|minute|second)s?$/;
const CACHE_LIMIT = 64;

export function createGTImports({ formatIcu, memory }) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const encoder = new TextEncoder();
  const cache = new Map();

  function cached(kind, locale, create) {
    const key = kind + '\0' + locale;
    let value = cache.get(key);
    if (value === undefined) {
      value = create();
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    } else cache.delete(key);
    cache.set(key, value);
    return value;
  }

  // Wasm passes pointers and sizes as signed 32-bit integers.
  function read(ptr, len) {
    return decoder.decode(
      new Uint8Array(memory().buffer, ptr >>> 0, len >>> 0)
    );
  }

  // Zero tells the SDK to show its plain fallback, as the native bridge does.
  function write(ptr, cap, format) {
    try {
      const bytes = encoder.encode(format());
      if (bytes.length > cap >>> 0) return 0n;
      new Uint8Array(memory().buffer, ptr >>> 0, bytes.length).set(bytes);
      return BigInt(bytes.length);
    } catch {
      return 0n;
    }
  }

  const systemLocale = () => new Intl.DateTimeFormat().resolvedOptions().locale;
  const localeOf = (ptr, len) => read(ptr, len) || systemLocale();

  function skeleton(kind, value, style, locale, timeZone) {
    if (/[{}'<]/.test(style)) throw new RangeError('Invalid skeleton');
    return formatIcu(
      `{v, ${kind}, ${style}}`,
      locale,
      { v: value },
      { timeZone }
    );
  }

  function number(value, style, code, locale) {
    if (style.startsWith('::'))
      return skeleton('number', value, style, locale, 'UTC');
    if (style === 'currency') {
      if (!/^[A-Za-z]{3}$/.test(code)) throw new RangeError('Invalid currency');
      return skeleton(
        'number',
        value,
        `::rounding-mode-half-up currency/${code.toUpperCase()}`,
        locale,
        'UTC'
      );
    }
    if (!Object.hasOwn(NUMBER_STYLES, style))
      throw new RangeError('Unknown number style');
    return skeleton(
      'number',
      value,
      '::' + NUMBER_STYLES[style],
      locale,
      'UTC'
    );
  }

  // PluralRules reads doubles. CLDR rules use only the final digits of a large
  // integer, so keep 15 of them plus a high digit in the exact range.
  function pluralOperand(value) {
    const suffix = 1_000_000_000_000_000n;
    if (value > 9_007_199_254_740_992n)
      return Number(suffix + (value % suffix));
    if (value < -9_007_199_254_740_992n)
      return Number(-suffix + (value % suffix));
    return Number(value);
  }

  function plural(locale, type, value) {
    return cached(
      type,
      locale,
      () => new Intl.PluralRules(locale, { type })
    ).select(value);
  }

  return {
    system_locale: (out, cap) => write(out, cap, systemLocale),
    number: (
      tag,
      tagLen,
      integer,
      value,
      mode,
      modeLen,
      code,
      codeLen,
      out,
      cap
    ) =>
      write(out, cap, () => {
        const locale = localeOf(tag, tagLen);
        const style = read(mode, modeLen);
        if (style === 'cardinal' || style === 'ordinal')
          return plural(locale, style, pluralOperand(integer));
        // PluralRules rounds to three decimal places by default, like `decimal`.
        if (style === 'fractional') return plural(locale, 'cardinal', value);
        return number(value, style, read(code, codeLen), locale);
      }),
    integer: (tag, tagLen, value, mode, modeLen, out, cap) =>
      write(out, cap, () =>
        number(value, read(mode, modeLen), '', localeOf(tag, tagLen))
      ),
    datetime: (
      tag,
      tagLen,
      unixMs,
      kind,
      kindLen,
      mode,
      modeLen,
      zone,
      zoneLen,
      out,
      cap
    ) =>
      write(out, cap, () => {
        const locale = localeOf(tag, tagLen);
        const kindName = read(kind, kindLen);
        const style = read(mode, modeLen);
        const timeZone =
          read(zone, zoneLen) ||
          new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const value = Number(unixMs);
        if (style.startsWith('::'))
          return skeleton('date', value, style, locale, timeZone);
        const length = /^(short|long|full)$/.test(style) ? style : 'medium';
        const formatter = cached(
          `date/${kindName}/${length}/${timeZone}`,
          locale,
          () =>
            new Intl.DateTimeFormat(locale, {
              timeZone,
              ...(kindName !== 'time' && { dateStyle: length }),
              ...(kindName !== 'date' && { timeStyle: length }),
            })
        );
        return formatter.format(value);
      }),
    relative: (tag, tagLen, value, unit, unitLen, out, cap) =>
      write(out, cap, () => {
        const match = UNITS.exec(read(unit, unitLen));
        if (!match) throw new RangeError('Unknown unit');
        const locale = localeOf(tag, tagLen);
        return cached(
          'relative',
          locale,
          () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
        ).format(value, match[1]);
      }),
  };
}
