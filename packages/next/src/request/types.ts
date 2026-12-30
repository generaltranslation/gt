export const REQUEST_FUNCTIONS = ['getLocale'] as const;

export type RequestFunctions = (typeof REQUEST_FUNCTIONS)[number];
