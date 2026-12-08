import type { Benchmark } from '../harness/types.ts';

const count = 300;

function paragraphs(): string {
  return Array.from(
    { length: count },
    (_, index) => `      <T>
        <p>
          Paragraph ${index}: welcome back, <Var>{names[${index} % names.length]}</Var>. You
          have <b>new messages</b> waiting in your inbox.
        </p>
      </T>`
  ).join('\n');
}

export const benchmark: Benchmark = {
  id: 't-rsc',
  title: '`<T>` in a server component',
  order: 1,
  files: () => ({
    'app/t-rsc/page.tsx': `import { T, Var } from 'gt-next';

const names = ['Ada', 'Grace', 'Linus', 'Margaret'];

export default function Page() {
  return (
    <main>
${paragraphs()}
    </main>
  );
}
`,
  }),
  measures: [
    { kind: 'http', label: 'RSC page', path: '/t-rsc', messages: count },
  ],
};
