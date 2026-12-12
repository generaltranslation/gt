import * as t from '@babel/types';
import traverse, { type NodePath, type Visitor } from '@babel/traverse';
import {
  isRequiredGTNamespace,
  resolveCommonJSExport,
} from '../constants/resolveIdentifier/isGTComponent';
import {
  isGTImportSource,
  isTranslationComponent,
} from '../constants/gt/helpers';
import { importsValue } from './importsValue';

// What a file React Compiler has compiled imports: the first for React 19, the second for React 17 and 18
const REACT_COMPILER_RUNTIMES = [
  'react/compiler-runtime',
  'react-compiler-runtime',
];

/** Whether a program imports a value that may be a translation component, by name or through a namespace that may hold one. */
export function importsComponent(
  ast: t.File | NodePath<t.Program>,
  mayRequire: boolean
): boolean {
  const program = 'node' in ast ? ast.node : ast.program;
  if (
    program.body.some(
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
    )
  )
    return true;
  if (!mayRequire) return false;

  let found = false;
  const visitor: Visitor = {
    Program(path) {
      // The source check also matches unrelated Unicode escapes and words like "required".
      if (!path.scope.hasGlobal('require')) path.stop();
    },
    VariableDeclarator(path) {
      if (isRequiredGTNamespace(path)) {
        found = true;
        path.stop();
        return;
      }
      for (const name of Object.keys(t.getBindingIdentifiers(path.node.id))) {
        const canonical = resolveCommonJSExport(path.node, name, path.scope);
        if (canonical && isTranslationComponent(canonical)) {
          found = true;
          path.stop();
          return;
        }
      }
    },
  };
  if ('node' in ast) ast.traverse(visitor);
  else traverse(ast, visitor);
  return found;
}

/** Whether React Compiler has already compiled this file (it calls the memo cache `c`). */
export function isCompiledByReactCompiler(ast: t.File): boolean {
  return importsValue(ast, REACT_COMPILER_RUNTIMES, ['c']);
}
