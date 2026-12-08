import type { Benchmark } from '../harness/types.ts';

const count = 300;

function paragraphs(): string {
  return Array.from(
    { length: count },
    (_, index) => `      <T>
        <p>
          Entry ${index}: thanks for checking in, <Var>{names[${index} % names.length]}</Var>.
          Your <b>weekly summary</b> is ready to read.
        </p>
      </T>`
  ).join('\n');
}

export const benchmark: Benchmark = {
  id: 't-client',
  title: '`<T>` in a client component',
  order: 2,
  files: () => ({
    'app/t-client/page.tsx': `import { Paragraphs } from './paragraphs';

export default function Page() {
  return <Paragraphs />;
}
`,
    'app/t-client/paragraphs.tsx': `'use client';

import { T, Var } from 'gt-next';

const names = ['Ada', 'Grace', 'Linus', 'Margaret'];

export function Paragraphs() {
  return (
    <main>
${paragraphs()}
    </main>
  );
}
`,
  }),
  measures: [
    {
      kind: 'http',
      label: 'client component (SSR)',
      path: '/t-client',
      messages: count,
    },
  ],
};
