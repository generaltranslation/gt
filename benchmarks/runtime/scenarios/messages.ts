import type { Benchmark } from '../harness/types.ts';

const sections = 50;
const rowCount = 20;

const entries: [
  key: string,
  declaration: string,
  row: string,
  render: string,
][] = [
  ['title', "msg('Project @@ overview')", '', 'm(messages.@@.title)'],
  [
    'description',
    "msg('Everything about project @@ in one place, updated every hour.')",
    '',
    'm(messages.@@.description)',
  ],
  [
    'greeting',
    'msg`Project @@: welcome back, ${{ name: user }}. Your dashboard is ready.`',
    '{ name }',
    'm(messages.@@.greeting, { name })',
  ],
  [
    'shared',
    'msg`Project @@: ${{ owner: user }} shared a report with ${{ team }}.`',
    '{ name, team }',
    'm(messages.@@.shared, { owner: name, team })',
  ],
  [
    'tasks',
    "(count: number) =>\n      msg`Project @@ has ${plural({ count }, { one: 'one open task', other: part`${n} open tasks` })}.`",
    '{ count }',
    'm(messages.@@.tasks(count))',
  ],
  [
    'budget',
    "(total: number) =>\n      msg`Project @@ has a budget of ${num({ total }, { style: 'currency', currency: 'EUR' })}.`",
    '{ total }',
    'm(messages.@@.budget(total))',
  ],
];

function sectionKey(index: number): string {
  return `project${index}`;
}

function declarations(): string {
  return Array.from({ length: sections }, (_, index) => {
    const fields = entries
      .map(
        ([key, declaration]) =>
          `    ${key}: ${declaration.replaceAll('@@', String(index))},`
      )
      .join('\n');
    return `  ${sectionKey(index)}: {\n${fields}\n  },`;
  }).join('\n');
}

function renders(): string {
  return Array.from({ length: sections }, (_, index) =>
    entries
      .map(([, , row, render]) => {
        const call = render.replaceAll('@@', sectionKey(index));
        return `      <p>{rows.map((${row}) => ${call}).join(' ')}</p>`;
      })
      .join('\n')
  ).join('\n');
}

const rows = `const names = ['Ada', 'Grace', 'Linus', 'Margaret', 'Alan', 'Barbara', 'Ken', 'Edsger'];
const teams = ['Platform', 'Billing', 'Search', 'Mobile', 'Growth', 'Design'];

export const rows = Array.from({ length: ${rowCount} }, (_, index) => ({
  name: names[index % names.length],
  team: teams[index % teams.length],
  count: index,
  total: (index + 1) * 123.45,
}));
`;

export const benchmark: Benchmark = {
  id: 'messages',
  title: '`useMessages()` / `await getMessages()`',
  order: 4,
  files: () => ({
    'app/messages/messages.ts': `import { msg, n, num, part, plural } from 'gt-next';

const user = 'Ada';
const team = 'Support';

export const messages = {
${declarations()}
};
`,
    'app/messages/rows.ts': rows,
    'app/messages/server/page.tsx': `import { getMessages } from 'gt-next/server';
import { messages } from '../messages';
import { rows } from '../rows';

export default async function Page() {
  const m = await getMessages();
  return (
    <main>
${renders()}
    </main>
  );
}
`,
    'app/messages/client/page.tsx': `import { Messages } from './messages';

export default function Page() {
  return <Messages />;
}
`,
    'app/messages/client/messages.tsx': `'use client';

import { useMessages } from 'gt-next';
import { messages } from '../messages';
import { rows } from '../rows';

export function Messages() {
  const m = useMessages();
  return (
    <main>
${renders()}
    </main>
  );
}
`,
  }),
  measures: [
    {
      kind: 'http',
      label: 'getMessages() (server)',
      path: '/messages/server',
      messages: sections * entries.length * rowCount,
    },
    {
      kind: 'http',
      label: 'useMessages() (client)',
      path: '/messages/client',
      messages: sections * entries.length * rowCount,
    },
  ],
};
