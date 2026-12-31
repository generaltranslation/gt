import { getI18nConfig } from 'gt-i18n/internal';
import { getFormatLocales } from '../../hooks/utils/getFormatLocales';

// Pure compute logic shared by the hook-based and RSC implementations. This
// module must stay free of hook/context imports so it can be reached from the
// components-rsc entrypoint.

type CurrencyProps = {
  /** Monetary amount to format; renders nothing when null or undefined. */
  children: number | bigint | null | undefined;
  /** ISO 4217 currency code (for example, 'USD' or 'EUR'). */
  currency: string;
  /** Additional Intl.NumberFormat options.
   * @defaultValue {}
   */
  options?: Intl.NumberFormatOptions;
  /** Optional variable name used to identify this placeholder in translations. */
  name?: string;
};

type ResolvedCurrencyProps = CurrencyProps & {
  _locale: string;
};

function computeCurrency({
  _locale,
  children,
  currency,
  options = {},
}: ResolvedCurrencyProps): string | null {
  const locales = getFormatLocales(_locale);
  const i18nConfig = getI18nConfig();
  if (children == null) return null;
  return i18nConfig.formatCurrency(children, currency, {
    locales,
    ...options,
  });
}

export { computeCurrency };
export type { CurrencyProps, ResolvedCurrencyProps };
