import { TransformState } from '../../state/types';

/**
 * Track t() function invocations
 * - Adds the translation content to the string collector
 */
export function registerTranslationComponent(
  state: TransformState,
  hash: string,
  options?: {
    children?: unknown;
    id?: string;
    context?: string;
    requiresReview?: boolean;
    hasDynamicSpread?: boolean;
  }
): void {
  // Increment counter
  const identifier = state.stringCollector.incrementCounter();
  // Add the translation content to the string collector
  state.stringCollector.setTranslationJsx(identifier, {
    hash,
    children: options?.children,
    id: options?.id,
    context: options?.context,
    requiresReview: options?.requiresReview,
    hasDynamicSpread: options?.hasDynamicSpread,
  });
}
