import { TraverseOptions } from '@babel/traverse';
import { TransformState } from '../state/types';
import {
  processCallExpression,
  type JsxInsertion,
} from '../processing/jsx-insertion/processCallExpression';
import {
  processImportDeclaration,
  JsxCalleeInfo,
} from '../processing/jsx-insertion/processImportDeclaration';
import { processProgram } from '../processing/jsx-insertion/processProgram';

/**
 * The purpose of this pass is to insert the translation component (GtInternalTranslateJsx)
 * and variable component (GtInternalVar) automatically into the Jsx tree.
 * This is specifically for browser builds only.
 *
 * <div>Hello</div> -> <div><GtInternalTranslateJsx>Hello</GtInternalTranslateJsx></div>
 */
export function jsxInsertionPass(
  state: TransformState,
  record?: (insertion: JsxInsertion) => void
): TraverseOptions {
  let alreadyImported = false;
  const countBefore = state.statistics.jsxInsertionsCount;

  const calleeInfo: JsxCalleeInfo = {
    singleCallee: null,
    multiCallee: null,
  };

  const onImportFound = () => {
    alreadyImported = true;
  };

  return {
    ImportDeclaration: processImportDeclaration(
      onImportFound,
      calleeInfo,
      state.settings.autoJsxImportSource
    ),
    CallExpression: processCallExpression(state, calleeInfo, record),
    Program: processProgram({
      state,
      countBefore,
      isAlreadyImported: () => alreadyImported,
      calleeInfo,
    }),
  };
}
