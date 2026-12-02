import type * as t from '@babel/types';
import {
  isGTImportSource,
  isTranslationComponent,
} from '../constants/gt/helpers';
import { importsValue } from './importsValue';

// What a file React Compiler has compiled imports: the first for React 19, the second for React 17 and 18
export const REACT_COMPILER_RUNTIMES = [
  'react/compiler-runtime',
  'react-compiler-runtime',
];

/** Whether a program imports a value that may be a translation component, by name or through a namespace that may hold one. */
export function importsComponent(program: t.Program): boolean {
  return program.body.some(
    (statement) =>
      statement.type === 'ImportDeclaration' &&
      statement.importKind !== 'type' &&
      isGTImportSource(statement.source.value) &&
      statement.specifiers.some(
        (specifier) =>
          specifier.type !== 'ImportSpecifier' ||
          (specifier.importKind !== 'type' &&
            isTranslationComponent(
              specifier.imported.type === 'Identifier'
                ? specifier.imported.name
                : specifier.imported.value
            ))
      )
  );
}

/** Whether React Compiler has already compiled this file (it calls the memo cache `c`). */
export function isCompiledByReactCompiler(ast: t.File): boolean {
  return importsValue(ast, REACT_COMPILER_RUNTIMES, ['c']);
}
