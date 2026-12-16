import { isValidLocale, type CustomMapping } from '@generaltranslation/format';

export function validateLocale(value: string, customMapping?: CustomMapping) {
  const locale = value.trim();
  if (!locale) return 'Enter a valid locale (e.g., en)';
  return (
    isValidLocale(locale, customMapping) || 'Enter a valid locale (e.g., en)'
  );
}

export function parseTypedLocale(value: string, customMapping?: CustomMapping) {
  const locale = value.trim();
  if (!locale) return null;
  return validateLocale(locale, customMapping) === true ? locale : null;
}

export function parseGlobPatterns(value: string) {
  return value
    .split(/\s+/)
    .map((path) => path.trim())
    .filter(Boolean);
}
