import { getGTState, useGTState } from '../runtime/state';

/** Read the current locale and translations each time the tag renders. */
export function useGT() {
  return useGTState().t;
}

export function useMessages() {
  return useGTState().m;
}

/** Load and bind a tag to the current locale, for use outside renders. */
export async function getGT() {
  return getGTState().getGT();
}

export async function getMessages() {
  return getGTState().getMessages();
}
