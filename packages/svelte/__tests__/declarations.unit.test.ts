import ts from 'typescript';
import { expect, it } from 'vitest';

it.each([
  { skipLibCheck: true, types: [] },
  { skipLibCheck: false, types: ['svelte'] },
])(
  'preserves NodeNext entry types with skipLibCheck=$skipLibCheck',
  ({ skipLibCheck, types }) => {
    const program = ts.createProgram(['__tests__/fixtures/consumer.mts'], {
      module: ts.ModuleKind.NodeNext,
      target: ts.ScriptTarget.ES2022,
      strict: true,
      noEmit: true,
      skipLibCheck,
      types,
    });
    expect(
      ts
        .getPreEmitDiagnostics(program)
        .map((diagnostic) =>
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
        )
    ).toEqual([]);
  },
  30_000
);
