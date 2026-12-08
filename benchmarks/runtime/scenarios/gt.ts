import type { Benchmark } from '../harness/types.ts';

const messageCount = 300;
const rowCount = 20;

const templates: [row: string, template: string][] = [
  ['{ name }', 't`@@: welcome back, ${{ name }}. Your dashboard is ready.`'],
  ['{ owner, team }', 't`@@: ${{ owner }} shared a report with ${{ team }}.`'],
  [
    '{ count }',
    "t`@@: you have ${plural({ count }, { one: 'one unread message', other: part`${n} unread messages` })} in your inbox.`",
  ],
  [
    '{ total }',
    "t`@@: your monthly total is ${num({ total }, { style: 'currency', currency: 'EUR' })}.`",
  ],
  ['', 't`@@: keep your profile up to date to get better suggestions.`'],
  ['', "t({ context: 'button' })`@@: Save changes`"],
  [
    '{ name, city, team }',
    't`@@: ${{ name }} moved to ${{ city }} and joined ${{ team }}.`',
  ],
  [
    '{ renewal }',
    "t`@@: the next billing cycle starts on ${date({ renewal }, { style: 'long', timeZone: 'UTC' })}.`",
  ],
];

function messages(prefix: string): string {
  return Array.from({ length: messageCount }, (_, index) => {
    const [row, template] = templates[index % templates.length];
    const message = template.replace('@@', `${prefix} ${index}`);
    return `      <p>{rows.map((${row}) => ${message}).join(' ')}</p>`;
  }).join('\n');
}

const rows = `const names = ['Ada', 'Grace', 'Linus', 'Margaret', 'Alan', 'Barbara', 'Ken', 'Edsger'];
const teams = ['Platform', 'Billing', 'Search', 'Mobile', 'Growth', 'Design'];
const cities = ['Lisbon', 'Paris', 'Berlin', 'Madrid', 'Rome', 'Vienna', 'Oslo'];

export const rows = Array.from({ length: ${rowCount} }, (_, index) => ({
  name: names[index % names.length],
  owner: names[(index + 3) % names.length],
  team: teams[index % teams.length],
  city: cities[index % cities.length],
  count: index,
  total: (index + 1) * 123.45,
  renewal: new Date(Date.UTC(2026, index % 12, 15)),
}));
`;

export const benchmark: Benchmark = {
  id: 'gt',
  title: '`useGT()` / `await getGT()`',
  order: 3,
  files: () => ({
    'app/gt/rows.ts': rows,
    'app/gt/server/page.tsx': `import { date, n, num, part, plural } from 'gt-next';
import { getGT } from 'gt-next/server';
import { rows } from '../rows';

export default async function Page() {
  const t = await getGT();
  return (
    <main>
${messages('Server notice')}
    </main>
  );
}
`,
    'app/gt/client/page.tsx': `import { Messages } from './messages';

export default function Page() {
  return <Messages />;
}
`,
    'app/gt/client/messages.tsx': `'use client';

import { date, n, num, part, plural, useGT } from 'gt-next';
import { rows } from '../rows';

export function Messages() {
  const t = useGT();
  return (
    <main>
${messages('Client notice')}
    </main>
  );
}
`,
  }),
  measures: [
    {
      kind: 'http',
      label: 'getGT() (server)',
      path: '/gt/server',
      messages: messageCount * rowCount,
    },
    {
      kind: 'http',
      label: 'useGT() (client)',
      path: '/gt/client',
      messages: messageCount * rowCount,
    },
  ],
};
