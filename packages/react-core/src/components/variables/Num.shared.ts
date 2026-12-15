import { getI18nConfig } from 'gt-i18n/internal';
import { getFormatLocales } from '../../hooks/utils/getFormatLocales';

// Pure compute logic shared by the hook-based and RSC implementations. This
// module must stay free of hook/context imports so it can be reached from the
// components-rsc entrypoint.

type NumProps = {
  /** Numeric value to format; renders nothing when null or undefined. */
  children: number | bigint | null | undefined;
  /** Intl.NumberFormat options overriding locale defaults.
   * @defaultValue {}
   */
  options?: Intl.NumberFormatOptions;
  /** Optional variable name used to identify this placeholder in translations. */
  name?: string;
};

type ResolvedNumProps = NumProps & {
  _locale: string;
};

function computeNum({
  _locale,
  children,
  options = {},
}: ResolvedNumProps): string | null {
  const locales = getFormatLocales(_locale);
  const i18nConfig = getI18nConfig();
  if (children == null) return null;
  return i18nConfig.formatNum(children, { locales, ...options });
}

export { computeNum };
export type { NumProps, ResolvedNumProps };
