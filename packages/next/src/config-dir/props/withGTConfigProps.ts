import type { GTCompilerOptions, GTConfig } from 'generaltranslation';
import type { MiddlewareConfig } from '../../middleware-dir/types';
import type { GTNextOptions } from '../schema';

type HeadersAndCookies = {
  localeHeaderName?: string;
  localeCookieName?: string;
  referrerLocaleCookieName?: string;
  localeRoutingEnabledCookieName?: string;
  resetLocaleCookieName?: string;
};

export type CompilerOptions = GTCompilerOptions & {
  /**
   * Which compiler plugin to use: babel, swc, or none
   * @default 'none'
   */
  type: 'babel' | 'swc' | 'none';
};

export const REQUEST_FUNCTION_TO_CONFIG_KEY = {
  getLocale: 'getLocalePath',
} as const;

// Middleware options are defaults for createNextMiddleware(), passed via env.
// Every gt.config.json key gt-next reads is accepted; GTConfig and
// GTNextOptions document them.
export type BaseWithGTConfigProps = MiddlewareConfig &
  Omit<GTConfig & GTNextOptions, keyof MiddlewareConfig | 'defaultLocale'> & {
    /** Required, here or in gt.config.json. */
    defaultLocale?: string;
    /** Path to gt.config.json. Defaults to the first standard location that exists. */
    config?: string;
    // GTConfig omits the file's dictionary path; see its definition.
    dictionary?: string;
    // Other
    experimentalCompilerOptions?: CompilerOptions;
    /** Build catalogs for handwritten server GTSegments with Turbopack and the gt CLI. */
    experimentalSplitTranslations?: 'segments';
    headersAndCookies?: HeadersAndCookies;
    _usingPlugin?: boolean;
  };

export type withGTConfigProps = BaseWithGTConfigProps & {
  /** Use GT_API_KEY instead. */
  apiKey?: never;
};
