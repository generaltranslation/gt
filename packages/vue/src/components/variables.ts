import { defineComponent, inject, type PropType } from 'vue';
import {
  formatCurrency,
  formatDateTime,
  formatNum,
  formatRelativeTime,
  formatRelativeTimeFromDate,
  withDefaultDateStyle,
} from 'generaltranslation/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { getRuntimeEnvironment } from 'gt-i18n/internal';
import { useGTState } from '../runtime/state';
import {
  asFragmentRoot,
  getFormatLocales,
  pluralCountKey,
  toPluralCount,
  withGTMetadata,
} from './utils';

type VariableProps = {
  /** Static label shown to translators. */
  name?: string;
};

type NumberFormatProps = VariableProps & {
  /** Formatting options forwarded to `Intl.NumberFormat`. */
  options?: Intl.NumberFormatOptions;
  /** Numeric value to format, or `null` to render empty. */
  value: number | bigint | null;
};

type DateTimeProps = VariableProps & {
  /** Formatting options forwarded to `Intl.DateTimeFormat`. */
  options?: Intl.DateTimeFormatOptions;
  /** `Date` instance, Unix timestamp in milliseconds, or `null` to render empty. */
  value: Date | number | null;
};

type RelativeTimeProps = VariableProps & {
  baseDate?: Date;
  options?: Intl.RelativeTimeFormatOptions;
} & (
    | { value: Date | null; unit?: Intl.RelativeTimeFormatUnit }
    | { value: Date | number | null; unit: Intl.RelativeTimeFormatUnit }
  );

type CurrencyProps = NumberFormatProps & {
  /** ISO 4217 three-letter currency code such as `"USD"`, `"EUR"`, or `"JPY"`. */
  currency: string;
};

/**
 * Marks its default-slot child as an opaque runtime value inside {@link T}.
 * The child renders unchanged and is reinserted wherever the translated rich
 * tree references it.
 *
 * @example
 * ```vue
 * <Var>{{ accountName }}</Var>
 * ```
 */
export const Var = /* @__PURE__ */ withGTMetadata<VariableProps>(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'Var',
    props: { name: String },
    setup(_props, { slots }) {
      return () => asFragmentRoot(slots.default?.() ?? null);
    },
  }),
  'variable-variable'
);

/**
 * Formats the required `value` prop with `Intl.NumberFormat`.
 */
export const Num = /* @__PURE__ */ withGTMetadata<NumberFormatProps>(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'Num',
    props: {
      name: String,
      /** @internal Locale selected by an owning rich translation pipeline. */
      _locale: String,
      /** Options forwarded to `Intl.NumberFormat`. */
      options: Object as PropType<Intl.NumberFormatOptions>,
      /** Runtime value to format. */
      value: {
        required: true,
        type: [Number, BigInt, null] as unknown as PropType<
          number | bigint | null
        >,
      },
    },
    setup(props) {
      const state = useGTState();
      return () => {
        if (props.value == null) return asFragmentRoot(null);
        return asFragmentRoot(
          formatNum(props.value, {
            locales: getVariableFormatLocales(props, state),
            ...props.options,
          })
        );
      };
    },
  }),
  'variable-number'
);

/**
 * The count of the nearest `<Plural>` or `<Ordinal>`, formatted as a number.
 * A translation can show it in any branch, like `#` in ICU.
 *
 * @example
 * ```vue
 * <Plural :n="count" one="One file"><N /> files</Plural>
 * ```
 */
export const N = /* @__PURE__ */ withGTMetadata(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'N',
    props: {
      /** @internal Locale selected by an owning rich translation pipeline. */
      _locale: String,
    },
    setup(props) {
      const state = useGTState();
      const plural = inject(pluralCountKey, undefined);
      return () => {
        const count = toPluralCount(plural?.n);
        if (count === undefined) {
          const diagnostic = createDiagnosticMessage({
            source: 'gt-vue',
            severity: 'Error',
            whatHappened: '<N> has no count to show',
            fix: 'Put it in a branch of a <Plural> or <Ordinal> whose n is a number',
          });
          if (getRuntimeEnvironment() === 'development') {
            throw new Error(diagnostic);
          }
          console.error(diagnostic);
          return asFragmentRoot(null);
        }
        return asFragmentRoot(
          formatNum(count, {
            locales: getVariableFormatLocales(props, state, plural?.locale),
          })
        );
      };
    },
  }),
  'variable-count'
);

/**
 * Formats the required `value` prop, a `Date` or a timestamp, with
 * `Intl.DateTimeFormat`: in the medium date style unless `options` sets a
 * style or a date or time field. Invalid dates are returned unchanged.
 */
export const DateTime = /* @__PURE__ */ withGTMetadata<DateTimeProps>(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'DateTime',
    props: {
      name: String,
      /** @internal Locale selected by an owning rich translation pipeline. */
      _locale: String,
      /** Options forwarded to `Intl.DateTimeFormat`. */
      options: Object as PropType<Intl.DateTimeFormatOptions>,
      /** Runtime value to format. */
      value: {
        required: true,
        type: [Date, Number, null] as unknown as PropType<Date | number | null>,
      },
    },
    setup(props) {
      const state = useGTState();
      return () => {
        const value = props.value;
        if (value == null) return asFragmentRoot(null);
        const formatted = Number.isNaN(new Date(value).getTime())
          ? String(value)
          : formatDateTime(value, {
              locales: getVariableFormatLocales(props, state),
              ...withDefaultDateStyle(props.options),
              timeZone: props.options?.timeZone ?? state.timeZone,
            });
        return asFragmentRoot(formatted);
      };
    },
  }),
  'variable-datetime'
);

/**
 * Formats the required `value` prop as an amount of the required `currency`.
 */
export const Currency = /* @__PURE__ */ withGTMetadata<CurrencyProps>(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'Currency',
    props: {
      name: String,
      /** @internal Locale selected by an owning rich translation pipeline. */
      _locale: String,
      /** ISO 4217 currency code. */
      currency: {
        required: true,
        type: String,
      },
      /** Additional options forwarded to `Intl.NumberFormat`. */
      options: Object as PropType<Intl.NumberFormatOptions>,
      /** Runtime value to format. */
      value: {
        required: true,
        type: [Number, BigInt, null] as unknown as PropType<
          number | bigint | null
        >,
      },
    },
    setup(props) {
      const state = useGTState();
      return () => {
        if (props.value == null) return asFragmentRoot(null);
        return asFragmentRoot(
          formatCurrency(props.value, props.currency, {
            locales: getVariableFormatLocales(props, state),
            ...props.options,
          })
        );
      };
    },
  }),
  'variable-currency'
);

/** Formats a date relative to `baseDate` or now, or an offset in the given `unit`. */
export const RelativeTime = /* @__PURE__ */ withGTMetadata<RelativeTimeProps>(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'RelativeTime',
    props: {
      _locale: String,
      name: String,
      baseDate: Date,
      options: Object as PropType<Intl.RelativeTimeFormatOptions>,
      unit: String as PropType<Intl.RelativeTimeFormatUnit>,
      value: {
        required: true,
        type: [Date, Number, null] as unknown as PropType<Date | number | null>,
      },
    },
    setup(props) {
      const state = useGTState();
      return () => {
        const { value, unit, baseDate } = props;
        if (value == null) return asFragmentRoot(null);
        const options = {
          ...props.options,
          locales: getVariableFormatLocales(props, state),
        };
        return asFragmentRoot(
          typeof value === 'number'
            ? unit
              ? formatRelativeTime(value, unit, options)
              : null
            : formatRelativeTimeFromDate(value, { ...options, baseDate })
        );
      };
    },
  }),
  'variable-relativetime'
);

/** The locale of an owning rich translation pipeline, or the active one. */
function getVariableFormatLocales(
  props: { _locale?: string },
  state: ReturnType<typeof useGTState>,
  branchLocale?: string
): string[] {
  return getFormatLocales(
    props._locale ?? branchLocale ?? state.getLocale(),
    state.resolveFormattingLocale
  );
}
