import '#lib/gt.ts';
import { loadTranslations, parseLocale } from 'gt-svelte';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ request }) => ({
  gt: await loadTranslations(parseLocale(request)),
});
