import type { Handle } from '@sveltejs/kit/hooks';
import { getLocaleDirection, parseLocale } from 'gt-svelte';
import '#lib/gt.ts';

export const handle: Handle = ({ event, resolve }) => {
  const locale = parseLocale(event.request);
  return resolve(event, {
    transformPageChunk: ({ html }) =>
      html
        .replace('%lang%', locale)
        .replace('%dir%', getLocaleDirection(locale)),
  });
};
