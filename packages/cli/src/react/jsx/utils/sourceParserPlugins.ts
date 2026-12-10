import type { ParserPlugin } from '@babel/parser';

/**
 * Babel plugins for a source file; `.ts` files have no JSX, so `<T>x` is an assertion.
 * Decorators are the legacy kind, as in the compiler: the standard plugin rejects parameter decorators.
 */
export function getSourceParserPlugins(file: string): ParserPlugin[] {
  const plugins: ParserPlugin[] = [
    // A declaration file may declare a const with no initializer.
    ['typescript', { dts: /\.d\.[cm]?ts$/.test(file) }],
    'decorators-legacy',
    'decoratorAutoAccessors',
  ];
  return /\.[cm]?ts$/.test(file) ? plugins : ['jsx', ...plugins];
}
