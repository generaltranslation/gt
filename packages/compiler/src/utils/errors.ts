import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';

/**
 * Create error location with filename and line number
 * @param node
 */
export function createErrorLocation(node: t.Node | undefined) {
  if (node?.loc?.start.line) {
    if (node.loc?.start.column) {
      return ` {filename}:${node.loc.start.line}:${node.loc.start.column}`;
    }
    return ` {filename}:${node.loc.start.line}`;
  }
  return ` {filename}`;
}

/** The CLI reads the props of these components from the source, where a spread shows none of them. */
export const createSpreadAttributeError = (component: string) =>
  createDiagnosticMessage({
    whatHappened: `<${component}> cannot take a spread attribute`,
    why: 'its props are read from the source',
    fix: 'Write each prop out on the component',
  });

export const createRemovedBranchComponentWarning = () =>
  createDiagnosticMessage({
    whatHappened: 'Ignored the branches of <Branch>',
    why: 'it was replaced by <Select>',
    fix: 'Write <Branch branch={...}> as <Select value={...}>',
  });

const T_COMPONENT_DYNAMIC_CONTENT_ERROR =
  'The <T> component cannot contain any dynamic content. ';

export function generateDynamicContentErrorMessage(name?: string) {
  return (
    T_COMPONENT_DYNAMIC_CONTENT_ERROR +
    (name
      ? `Wrap the "${name}" variable in a <Var> component.`
      : 'All variables must be wrapped in a <Var> component or other Variable Components.')
  );
}
