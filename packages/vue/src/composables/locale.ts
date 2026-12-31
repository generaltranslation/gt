import { computed, toRef, toValue, type MaybeRefOrGetter, type Ref } from 'vue';
import { getI18nConfig, type LocaleCandidates } from 'gt-i18n/internal';
import { getGTState, useGTState } from '../runtime/state';

export function getLocale(): string {
  return getGTState().getLocale();
}

/** @param locale - Locale or list in order of preference. */
export async function setLocale(
  locale: NonNullable<LocaleCandidates>
): Promise<void> {
  return getGTState().setLocale(locale);
}

/** @param locale - Locale to describe, defaulting to the current one. */
export function getLocaleProperties(locale = getLocale()) {
  return getI18nConfig().getLocaleProperties(locale);
}

export function useLocale(): Readonly<Ref<string>> {
  return toRef(useGTState().getLocale);
}

export function useSetLocale() {
  return useGTState().setLocale;
}

export function useDefaultLocale(): string {
  return getI18nConfig().getDefaultLocale();
}

export function useLocales(): readonly string[] {
  return getI18nConfig().getLocales();
}

export function useCustomMapping() {
  return getI18nConfig().getCustomMapping();
}

export function useFormatLocales() {
  const state = useGTState();
  return computed(() => [state.resolveFormattingLocale(state.getLocale())]);
}

/** @param locale - Reactive or fixed locale, defaulting to the current one. */
export function useLocaleProperties(
  locale: MaybeRefOrGetter<string> = useLocale()
) {
  return computed(() => getLocaleProperties(toValue(locale)));
}

/** @param locale - Reactive or fixed locale, defaulting to the current one. */
export function useLocaleDirection(
  locale: MaybeRefOrGetter<string> = useLocale()
) {
  return computed(() => getI18nConfig().getLocaleDirection(toValue(locale)));
}
