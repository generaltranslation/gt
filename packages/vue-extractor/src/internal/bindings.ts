import type { Binding } from '@babel/traverse';

/** Whether this module never reassigns a binding; Babel's `constant` is false for every import since 7.29.16. */
export function isNeverReassigned(binding: Binding): boolean {
  return binding.constantViolations.length === 0;
}
