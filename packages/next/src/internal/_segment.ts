import type { PlacedTranslationsProps } from '../provider/PlacedTranslations';

/**
 * A page that client code imports renders without the translations of its
 * seed.
 */
export function PlacedTranslations({ children }: PlacedTranslationsProps) {
  return children;
}
