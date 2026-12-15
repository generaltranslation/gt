import { getI18nConfig } from 'gt-i18n/internal';
import { getFormatLocales } from '../../hooks/utils/getFormatLocales';

// Pure compute logic shared by the hook-based and RSC implementations. This
// module must stay free of hook/context imports so it can be reached from the
// components-rsc entrypoint.

type RelativeTimeProps = {
  /** Target Date to format relative to baseDate (or now); renders nothing when omitted without value/unit. */
  children?: Date | null | undefined;
  /** Optional variable name used to identify this placeholder in translations. */
  name?: string;
  /** Explicit numeric offset paired with unit instead of computing a diff from children. */
  value?: number;
  /** Relative time unit (for example, 'day' or 'hour') used with value or to override automatic unit selection. */
  unit?: Intl.RelativeTimeFormatUnit;
  /** Reference Date used when computing the relative offset from children; defaults to the current time. */
  baseDate?: Date;
  /** Intl.RelativeTimeFormat options overriding locale defaults.
   * @defaultValue { style: 'long', numeric: 'auto' }
   */
  options?: Intl.RelativeTimeFormatOptions;
};

type ResolvedRelativeTimeProps = RelativeTimeProps & {
  _locale: string;
};

function computeRelativeTime({
  _locale,
  children,
  value,
  unit,
  baseDate,
  options = {},
}: ResolvedRelativeTimeProps): string | null {
  const locales = getFormatLocales(_locale);
  const i18nConfig = getI18nConfig();

  if (process.env.NODE_ENV === 'development' && value !== undefined && !unit) {
    // eslint-disable-next-line no-console
    console.warn(
      '<RelativeTime>: `value` was provided without `unit`. The `value` prop will be ignored.'
    );
  }

  if (value !== undefined && unit) {
    return i18nConfig.formatRelativeTime(value, unit, {
      locales,
      numeric: options.numeric,
      style: options.style,
      localeMatcher: options.localeMatcher,
    });
  }

  if (children != null) {
    return i18nConfig.formatRelativeTimeFromDate(children, {
      locales,
      baseDate,
      numeric: options.numeric,
      style: options.style,
      localeMatcher: options.localeMatcher,
    });
  }

  return null;
}

export { computeRelativeTime };
export type { RelativeTimeProps, ResolvedRelativeTimeProps };
