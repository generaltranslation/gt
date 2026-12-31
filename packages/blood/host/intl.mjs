// The `gt` imports of a Blood WebAssembly module, formatted with Intl.
// Pass `formatIcu` from @generaltranslation/icu/parser, which reads ICU skeletons.

const NUMBER_STYLES = {
  decimal: '.### rounding-mode-half-up',
  integer: 'precision-integer rounding-mode-half-up',
  percent: 'percent scale/100 precision-integer rounding-mode-half-up',
};
const UNITS = /^(year|quarter|month|week|day|hour|minute|second)s?$/;
const CACHE_LIMIT = 64;

// Intl can't look up a region's currency. Each entry lists the regions that use one, from CLDR.
const CURRENCIES = `
  AED:AE AFN:AF ALL:AL AMD:AM AOA:AO ARS:AR AUD:AUCCCXHMKINFNRTV AWG:AW
  AZN:AZ BAM:BA BBD:BB BDT:BD BHD:BH BIF:BI BMD:BM BND:BN BOB:BO BRL:BR
  BSD:BS BTN:BT BWP:BW BYN:BY BZD:BZ CAD:CA CDF:CD CHF:CHLI CLP:CL
  CNY:CN COP:CO CRC:CR CUP:CU CVE:CV CZK:CZ DJF:DJ DKK:DKFOGL DOP:DO
  DZD:DZ EGP:EG ERN:ER ETB:ET
  EUR:ADATAXBEBGBLCYDEEAEEESEUFIFRGFGPGRHRICIEITLTLULVMC
  EUR:MEMFMQMTNLPMPTRESISKSMTFVAXKYT FJD:FJ FKP:FK GBP:GBGGGSIMJETA
  GEL:GE GHS:GH GIP:GI GMD:GM GNF:GN GTQ:GT GYD:GY HKD:HK HNL:HN HTG:HT
  HUF:HU IDR:ID ILS:ILPS INR:IN IQD:IQ IRR:IR ISK:IS JMD:JM JOD:JO
  JPY:JP KES:KE KGS:KG KHR:KH KMF:KM KPW:KP KRW:KR KWD:KW KYD:KY KZT:KZ
  LAK:LA LBP:LB LKR:LK LRD:LR LYD:LY MAD:EHMA MDL:MD MGA:MG MKD:MK
  MMK:MM MNT:MN MOP:MO MRU:MR MUR:MU MVR:MV MWK:MW MXN:MX MYR:MY MZN:MZ
  NAD:NA NGN:NG NIO:NI NOK:BVNOSJ NPR:NP NZD:CKNUNZPNTK OMR:OM PAB:PA
  PEN:PE PGK:PG PHP:PH PKR:PK PLN:PL PYG:PY QAR:QA RON:RO RSD:RS RUB:RU
  RWF:RW SAR:SA SBD:SB SCR:SC SDG:SD SEK:SE SGD:SG SHP:ACSH SLE:SL
  SOS:SO SRD:SR SSP:SS STN:ST SUR:SU SYP:SY SZL:SZ THB:TH TJS:TJ TMT:TM
  TND:TN TOP:TO TPE:TP TRY:TR TTD:TT TWD:TW TZS:TZ UAH:UA UGX:UG
  USD:ASBQDGECFMGUIOMHMPPRPWSVTCTLUMUSVGVI UYU:UY UZS:UZ VED:VE VND:VN
  VUV:VU WST:WS XAF:CFCGCMGAGQTD XCD:AGAIDMGDKNLCMSVC XCG:CWSX
  XOF:BFBJCIGWMLNESNTG XPF:NCPFWF XXX:AQCP YER:YE ZAR:LSZA ZMW:ZM ZWG:ZW
`;

function localeCurrency(locale) {
  const tag = new Intl.Locale(locale);
  const { region } = tag;
  // Only the Unicode extension sets a currency or region, not private-use subtags.
  const extension =
    /-u(-.*?)(?=-[a-z\d]-|$)/.exec(tag.toString().split('-x-')[0])?.[1] ?? '';
  const chosen = /-cu-([a-z]{3})(?=-|$)/.exec(extension)?.[1];
  if (chosen) return chosen;
  const place =
    /-rg-([a-z]{2})zzzz/.exec(extension)?.[1].toUpperCase() ?? region;
  const code =
    place &&
    new RegExp(`([A-Z]{3}):(?:[A-Z]{2})*?${place}`).exec(CURRENCIES)?.[1];
  if (!code) throw new RangeError('No currency for this locale');
  return code;
}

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
    // Intl takes a compound unit whole, but ICU can spell it in two tokens.
    const per = /per-measure-unit\/[a-z]+-(\S+) ?/.exec(style);
    if (per)
      style = style
        .replace(per[0], '')
        .replace(
          /(?:measure-unit\/[a-z]+-|unit\/)(\S+)/,
          `unit/$1-per-${per[1]}`
        )
        .trim();
    return formatIcu(
      `{v, ${kind}, ${style}}`,
      locale,
      { v: value },
      { timeZone }
    );
  }

  function number(value, style, code, locale) {
    if (style.startsWith('::')) {
      const tokens = style.slice(2).trim().split(/\s+/);
      if (!tokens[0]) throw new RangeError('Empty number skeleton');
      // Direct ICU skeletons default to half-even and six places, unlike Intl.
      if (!tokens.some((token) => token.startsWith('rounding-mode-')))
        tokens.push('rounding-mode-half-even');
      if (
        !tokens.some((token) =>
          /^(?:[.@]|precision-|currency\/|compact-|KK?$)/.test(token)
        )
      )
        tokens.push('.######');
      if (typeof value === 'bigint') {
        // Intl accepts exact decimal strings, but a fractional scale cannot multiply a bigint.
        const index = tokens.findIndex((token) => token.startsWith('scale/'));
        const scale = /^scale\/([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(
          tokens[index]
        );
        if (scale && (scale[2] || scale[3])) {
          const [, sign, whole, fraction = '', exponent = '0'] = scale;
          const product = value * BigInt(sign + whole + fraction);
          value = `${product}e${Number(exponent) - fraction.length}`;
          tokens[index] = 'scale/1';
        }
      }
      return skeleton('number', value, '::' + tokens.join(' '), locale, 'UTC');
    }
    if (style === 'currency') {
      code ||= localeCurrency(locale);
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
