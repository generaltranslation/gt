import { getGT, getLocale } from 'gt-svelte';
import { initializeGTSPA, t } from 'gt-svelte/spa';
import * as testing from 'gt-svelte/testing';

export const locale: string = getLocale();
export const translated: string = (await getGT())`Saved`;
await initializeGTSPA({ defaultLocale: 'en' });

// @ts-expect-error Locale codes are strings.
export const invalidLocale: number = getLocale();
// @ts-expect-error A getter returns a tag, not a flag.
export const invalidTag: boolean = await getGT();
// @ts-expect-error The SPA requires a configured default locale.
await initializeGTSPA({});
// @ts-expect-error A translated message is a string.
export const invalidText: number = t`Saved`;
// @ts-expect-error Testing preserves the locale type.
export const invalidTestLocale: number = testing.getLocale();
// @ts-expect-error Testing preserves the tag type.
export const invalidTestTag: boolean = await testing.getGT();
