export function labels(t: (s: string, o?: object) => string) {
  return t('Book', { $context: 'noun' });
}
