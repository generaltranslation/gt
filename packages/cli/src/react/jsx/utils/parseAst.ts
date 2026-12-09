import * as t from '@babel/types';
import traverseModule from '@babel/traverse';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

import { ParseResult } from '@babel/parser';
import * as babel from '@babel/types';
import { ImportDeclaration, VariableDeclaration } from '@babel/types';
import { GTLibrary, isGTImportSource } from '../../../types/libraries.js';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';

type NodeWithParentBody = t.Node & {
  parent?: {
    body?: t.Statement[];
  };
};

function determineModuleType(ast: ParseResult<t.File>) {
  let isESM = false;
  traverse(ast, {
    ImportDeclaration() {
      isESM = true;
    },
    ExportDefaultDeclaration() {
      isESM = true;
    },
    ExportNamedDeclaration() {
      isESM = true;
    },
  });
  return isESM;
}

export type ImportItem =
  | string
  | {
      local: string;
      imported: string;
      source: string;
    };

function generateImports(
  needsImport: ImportItem[],
  isESM: boolean,
  importMap: Record<string, { name: string; source: string }>
) {
  // Group imports by their source
  const importsBySource = needsImport.reduce(
    (acc, imp) => {
      if (typeof imp === 'string') {
        // Handle standard GT component imports
        const importInfo = importMap[imp];
        if (!importInfo) {
          throw new Error(
            createDiagnosticMessage({
              source: 'gt',
              severity: 'Error',
              whatHappened: `No import source is known for ${imp}`,
            })
          );
        }
        const source = importInfo.source;
        if (!acc[source]) acc[source] = [];
        acc[source].push({ local: imp, imported: importInfo.name });
      } else {
        // Handle custom imports (like config)
        const source = imp.source;
        if (!acc[source]) acc[source] = [];
        acc[source].push({ local: imp.local, imported: imp.imported });
      }
      return acc;
    },
    {} as Record<string, { local: string; imported: string }[]>
  );

  // Generate import nodes for each source
  const importNodes = Object.entries(importsBySource).map(
    ([source, imports]) => {
      if (isESM) {
        return babel.importDeclaration(
          imports.map((imp) =>
            imp.imported === 'default'
              ? babel.importDefaultSpecifier(babel.identifier(imp.local))
              : babel.importSpecifier(
                  babel.identifier(imp.local),
                  babel.identifier(imp.imported)
                )
          ),
          babel.stringLiteral(source)
        );
      } else {
        // For CommonJS, handle default imports differently
        const [firstImport] = imports;
        return babel.variableDeclaration('const', [
          babel.variableDeclarator(
            firstImport && imports.some((imp) => imp.imported === 'default')
              ? babel.identifier(firstImport.local)
              : babel.objectPattern(
                  imports.map((imp) =>
                    babel.objectProperty(
                      babel.identifier(imp.local),
                      babel.identifier(imp.imported),
                      false,
                      imp.local === imp.imported
                    )
                  )
                ),
            babel.callExpression(babel.identifier('require'), [
              babel.stringLiteral(source),
            ])
          ),
        ]);
      }
    }
  );
  return importNodes;
}

/*
 * This function traverses the AST and records the relevant imports for the pkg.
 * It also records the import aliases for the T and Var components. (in case of conflicts)
 */
export function generateImportMap(ast: ParseResult<t.File>, pkg: string) {
  const importAlias = { TComponent: 'T', VarComponent: 'Var' };
  // Check existing imports
  let initialImports: string[] = [];
  traverse(ast, {
    ImportDeclaration(path) {
      const source = path.node.source.value;
      if (source === pkg) {
        initialImports = [
          ...initialImports,
          ...path.node.specifiers.map((spec) => {
            // For named imports (import { x as y }), use the original name
            if (babel.isImportSpecifier(spec)) {
              return babel.isIdentifier(spec.imported)
                ? spec.imported.name
                : spec.imported.value;
            }
            // For default imports, fall back to local name
            return spec.local.name;
          }),
        ];
      }
      // Check for conflicting imports only if they're not from gt libraries
      if (source !== pkg) {
        path.node.specifiers.forEach((spec) => {
          if (
            babel.isImportSpecifier(spec) ||
            babel.isImportDefaultSpecifier(spec)
          ) {
            if (spec.local.name === 'T') importAlias.TComponent = 'GTT';
            if (spec.local.name === 'Var') importAlias.VarComponent = 'GTVar';
          }
        });
      }
    },
    VariableDeclaration(path) {
      const declaration = path.node.declarations[0];
      if (!declaration) return;

      // Handle const { T, Var } = require('pkg')
      if (
        babel.isCallExpression(declaration.init) &&
        babel.isIdentifier(declaration.init.callee) &&
        declaration.init.callee.name === 'require' &&
        babel.isStringLiteral(declaration.init.arguments[0]) &&
        declaration.init.arguments[0].value === pkg &&
        babel.isObjectPattern(declaration.id)
      ) {
        initialImports = [
          ...initialImports,
          ...declaration.id.properties
            .map((prop) => {
              if (
                babel.isObjectProperty(prop) &&
                babel.isIdentifier(prop.key)
              ) {
                return prop.key.name;
              }
              return '';
            })
            .filter(Boolean),
        ];
      }

      // Handle const temp = require('pkg') followed by const { T, Var } = temp
      if (
        babel.isCallExpression(declaration.init) &&
        babel.isIdentifier(declaration.init.callee) &&
        declaration.init.callee.name === 'require' &&
        babel.isStringLiteral(declaration.init.arguments[0]) &&
        declaration.init.arguments[0].value === pkg &&
        babel.isIdentifier(declaration.id)
      ) {
        const requireVarName = declaration.id.name;
        const parentBody =
          babel.isProgram(path.parent) || babel.isBlockStatement(path.parent)
            ? path.parent.body
            : [];

        // Look for subsequent destructuring
        for (const node of parentBody) {
          if (
            babel.isVariableDeclaration(node) &&
            node.declarations[0] &&
            babel.isObjectPattern(node.declarations[0].id) &&
            babel.isMemberExpression(node.declarations[0].init) &&
            babel.isIdentifier(node.declarations[0].init.object) &&
            node.declarations[0].init.object.name === requireVarName
          ) {
            initialImports = [
              ...initialImports,
              ...node.declarations[0].id.properties
                .map((prop) => {
                  if (
                    babel.isObjectProperty(prop) &&
                    babel.isIdentifier(prop.key)
                  ) {
                    return prop.key.name;
                  }
                  return '';
                })
                .filter(Boolean),
            ];
          }
        }
      }

      // Check for conflicting requires
      if (
        babel.isCallExpression(declaration.init) &&
        babel.isIdentifier(declaration.init.callee) &&
        declaration.init.callee.name === 'require' &&
        babel.isStringLiteral(declaration.init.arguments[0]) &&
        declaration.init.arguments[0].value !== pkg &&
        babel.isObjectPattern(declaration.id)
      ) {
        declaration.id.properties.forEach((prop) => {
          if (babel.isObjectProperty(prop) && babel.isIdentifier(prop.value)) {
            if (prop.value.name === 'T') importAlias.TComponent = 'GTT';
            if (prop.value.name === 'Var') importAlias.VarComponent = 'GTVar';
          }
        });
      }

      // Add check for intermediate variable conflict
      if (babel.isIdentifier(declaration.id)) {
        if (declaration.id.name === 'T') importAlias.TComponent = 'GTT';
        if (declaration.id.name === 'Var') importAlias.VarComponent = 'GTVar';
      }
    },
  });
  return { initialImports, importAlias };
}

function insertImports(
  ast: ParseResult<t.File>,
  importNodes: (t.ImportDeclaration | t.VariableDeclaration)[]
) {
  // Find the best position to insert the imports
  let insertIndex = 0;
  for (let i = 0; i < ast.program.body.length; i++) {
    if (!babel.isImportDeclaration(ast.program.body[i])) {
      insertIndex = i;
      break;
    }
    insertIndex = i + 1;
  }

  // Insert all import nodes
  ast.program.body.splice(insertIndex, 0, ...importNodes);
}

export function createImports(
  ast: ParseResult<t.File>,
  needsImport: ImportItem[],
  importMap: Record<string, { name: string; source: string }>
) {
  const isESM = determineModuleType(ast);

  const importNodes = generateImports(needsImport, isESM, importMap);

  insertImports(ast, importNodes);
}

export interface ImportNameResult {
  local: string;
  original: string;
}

export function extractImportName(
  node: ImportDeclaration | VariableDeclaration,
  pkgs: GTLibrary[],
  translationFuncs: string[]
): ImportNameResult[] {
  const results: ImportNameResult[] = [];

  if (node.type === 'ImportDeclaration') {
    // Handle ES6 imports
    if (isGTImportSource(node.source.value, pkgs)) {
      for (const specifier of node.specifiers) {
        if (specifier.type !== 'ImportSpecifier') continue;
        // A quoted name, as in `import { 'T' as T }`, is a string literal.
        const original =
          'name' in specifier.imported
            ? specifier.imported.name
            : specifier.imported.value;
        if (translationFuncs.includes(original)) {
          results.push({ local: specifier.local.name, original });
        }
      }
    }
  } else if (node.type === 'VariableDeclaration') {
    // Handle CJS requires
    for (const declaration of node.declarations) {
      // Handle direct require with destructuring
      if (
        declaration.init?.type === 'CallExpression' &&
        declaration.init.callee.type === 'Identifier' &&
        declaration.init.callee.name === 'require' &&
        declaration.init.arguments[0]?.type === 'StringLiteral' &&
        isGTImportSource(
          (
            (declaration!.init as t.CallExpression)
              .arguments[0] as t.StringLiteral
          ).value,
          pkgs
        )
      ) {
        // Handle destructuring case: const { T } = require('gt-next')
        if (declaration.id.type === 'ObjectPattern') {
          for (const prop of declaration.id.properties) {
            if (
              prop.type === 'ObjectProperty' &&
              prop.key.type === 'Identifier' &&
              translationFuncs.includes(prop.key.name) &&
              prop.value.type === 'Identifier'
            ) {
              results.push({
                local: prop.value.name,
                original: prop.key.name,
              });
            }
          }
        }
        // Handle intermediate variable case: const temp = require('gt-next')
        else if (declaration.id.type === 'Identifier') {
          const requireVarName = declaration.id.name;
          const parentBody = (node as NodeWithParentBody).parent?.body;
          if (parentBody) {
            for (const stmt of parentBody) {
              if (
                stmt.type === 'VariableDeclaration' &&
                stmt.declarations[0]?.id.type === 'Identifier' &&
                stmt.declarations[0]?.init?.type === 'MemberExpression' &&
                stmt.declarations[0].init.object.type === 'Identifier' &&
                stmt.declarations[0].init.object.name === requireVarName &&
                stmt.declarations[0].init.property.type === 'Identifier' &&
                translationFuncs.includes(
                  stmt.declarations[0].init.property.name
                )
              ) {
                results.push({
                  local: stmt.declarations[0].id.name,
                  original: stmt.declarations[0].init.property.name,
                });
              }
            }
          }
        }
      }
      // Handle member expression assignment: const TranslateFunc = temp.T
      if (
        declaration.init?.type === 'MemberExpression' &&
        declaration.init.property.type === 'Identifier' &&
        translationFuncs.includes(declaration.init.property.name) &&
        declaration.id.type === 'Identifier'
      ) {
        results.push({
          local: declaration.id.name,
          original: declaration.init.property.name,
        });
      }
    }
  }
  return results;
}
