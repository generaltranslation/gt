import type { GTCompilerOptions, GTConfig } from 'generaltranslation';
import type { MiddlewareConfig } from '../../middleware-dir/types';
import type { InferInput } from 'valibot';
import type { GTNextOptions, WithGTConfigPropsSchema } from '../schema';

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
    /**
     * Experimental: production App Router builds stop sending client
     * components the translations of `<T>` that only server components render.
     * Needs `experimentalCompilerOptions.type` `'swc'` (next@16.1.0+) with
     * `compileTimeHash` on; any other compiler warns and sends every
     * translation. A `<T>` in a client component must be one the GT compiler
     * hashes, `T` imported directly from `gt-next` and written as JSX;
     * otherwise its translation can be left out when a server component
     * renders the same content.
     *
     * In a production Turbopack build, choose which pages and layouts
     * send translations with their client components.
     *
     * - `'segments'` selects only a handwritten
     *   `<GTSegment experimentalScope="route">` returned unconditionally by
     *   a server page or non-root layout. Unmarked files inherit the nearest
     *   eligible layout's translations. The provider sends the remaining
     *   client keys, or its direct child `<GTSegment experimentalScope="root">`
     *   sends them when the provider sets `disableProviderStreaming`.
     * - `true` lets the compiler add boundaries automatically.
     *
     * In automatic mode the SWC plugin wraps a server `page` file, and a `layout` file below the
     * root layout with a page below it, in a `PlacedTranslations` when its
     * default export is a function
     * written in that file (a function declaration it never reassigns, an
     * arrow or function expression, or the name of one declared there with
     * `function`, `const` or `let`) and it exports no `dynamic` other than the
     * literal `'auto'` or `'force-dynamic'`; `'use client'` files and files in
     * private folders (`_lib`) are not wrapped. Each wrapped page or layout
     * then sends the translations of the compiled client `<T>` and `useGT()`
     * messages in the client chunks its own entry loads, less those a wrapped layout around it
     * already sends, so pages that share a component each send its
     * translations. What an `error`, `loading`, `template` or `not-found`
     * file loads, or a page that is not wrapped, is sent by the nearest
     * wrapped layout around it, which for such a file directly in a parallel
     * route's folder is one above the slot. Every other translation stays
     * with the root layout: those of the root layout itself, of `default`
     * files, of chunks loaded lazily on the client, and of a page, and the
     * layouts around it, that can render with a `page`, `layout`, `default`
     * or `template` file exporting `dynamic` other than the literal `'auto'`
     * or `'force-dynamic'`, which can make it static. A component loaded
     * with `next/dynamic` from a server component is sent with the page or
     * layout that loads it. A webpack build, `next dev` and a static export
     * wrap nothing, and a file with a `'use cache'` function is not wrapped.
     *
     * Known limitation: an unhashed client `<T>` can also lose its
     * translation when a compiled `<T>` with the same content is sent with
     * another page or layout.
     */
    experimentalSplitTranslations?: InferInput<
      typeof WithGTConfigPropsSchema
    >['experimentalSplitTranslations'];
    headersAndCookies?: HeadersAndCookies;
    _usingPlugin?: boolean;
  };

export type withGTConfigProps = BaseWithGTConfigProps & {
  /** Use GT_API_KEY instead. */
  apiKey?: never;
};
