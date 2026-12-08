import type { Benchmark } from '../harness/types.ts';

const count = 300;

const tShapes: ((index: number) => string)[] = [
  (index) => `Section ${index}: Your changes were saved.`,
  (index) => `Section ${index}: Welcome back, \${{ name }}!`,
  (index) =>
    `Section ${index}: \${{ name }} invited you to a project in \${{ city }}.`,
  (index) => `Section ${index}: You have \${{ unread }} unread notifications.`,
  (index) => `Section ${index}: The export finished without errors.`,
  (index) =>
    `Section ${index}: Hello \${{ name }}, your order ships from \${{ city }} in \${{ days }} days.`,
  (index) =>
    `Section ${index}: \${plural({ unread }, { one: 'One new message', other: part\`\${n} new messages\` })}`,
  (index) => `Section ${index}: Last synced by \${{ name }}.`,
];

const mShapes: ((index: number) => string)[] = [
  (index) => `Notice ${index}: Your password was changed.`,
  (index) => `Notice ${index}: Good morning, \${{ name }}.`,
  (index) => `Notice ${index}: \${{ name }} moved the file to \${{ city }}.`,
  (index) => `Notice ${index}: \${{ unread }} items are waiting for review.`,
  (index) => `Notice ${index}: This page has not been published yet.`,
  (index) =>
    `Notice ${index}: \${{ name }} shared a folder from \${{ city }} \${{ days }} days ago.`,
  (index) =>
    `Notice ${index}: \${plural({ unread }, { one: 'One file uploaded', other: part\`\${n} files uploaded\` })}`,
  (index) => `Notice ${index}: Signed in as \${{ name }}.`,
];

function templates(
  tag: string,
  shapes: ((index: number) => string)[],
  indent: string
): string {
  return Array.from(
    { length: count },
    (_, index) => `${indent}${tag}\`${shapes[index % shapes.length](index)}\`,`
  ).join('\n');
}

function nodeEntry(imports: string, label: string, render: string): string {
  return `import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
${imports}
import { runNodeBench } from '../../bench-kit/node';

await initializeGT({
  defaultLocale: 'en',
  locales: ['fr'],
  locale: 'fr',
  loadTranslations: async (locale: string) =>
    JSON.parse(
      await readFile(join(process.cwd(), 'public', '_gt', \`\${locale}.json\`), 'utf8')
    ),
});

${render}

const rendered = render();
const untranslated = rendered.filter((message) => !message.startsWith('‹fr›'));
if (rendered.length !== ${count} || untranslated.length > 0) {
  throw new Error(
    \`${label}: \${untranslated.length} of \${rendered.length} messages rendered untranslated, e.g. \${JSON.stringify(untranslated[0])}\`
  );
}

await runNodeBench(render);
`;
}

export const benchmark: Benchmark = {
  id: 't-m',
  title: '`t` / `m` functions',
  order: 5,
  // `gt generate` scans only app/, components/, pages/ and src/ by default, so the messages live under components/.
  files: () => ({
    'components/t-m/t-messages.ts': `import { part, plural, n, t } from 'gt-i18n';

export function renderTMessages(
  name: string,
  city: string,
  unread: number,
  days: number
): string[] {
  return [
${templates('t', tShapes, '    ')}
  ];
}
`,
    'components/t-m/m-messages.ts': `import { msg, part, plural, n } from 'gt-i18n';

const name = 'Ada';
const city = 'Lisbon';
const unread = 7;
const days = 3;

export const messages = [
${templates('msg', mShapes, '  ')}
];
`,
    'node/t-m/t.ts': nodeEntry(
      `import { initializeGT } from 'gt-i18n';
import { renderTMessages } from '../../components/t-m/t-messages';`,
      't (gt-i18n)',
      `function render(): string[] {
  return renderTMessages('Ada', 'Lisbon', 7, 3);
}`
    ),
    'node/t-m/m.ts': nodeEntry(
      `import { initializeGT, m } from 'gt-i18n';
import { messages } from '../../components/t-m/m-messages';`,
      'm (gt-i18n)',
      `function render(): string[] {
  return messages.map((message) => m(message));
}`
    ),
  }),
  measures: [
    {
      kind: 'node',
      label: 't (gt-i18n)',
      entry: 'node/t-m/t.ts',
      operations: count,
      operation: 'message',
    },
    {
      kind: 'node',
      label: 'm (gt-i18n)',
      entry: 'node/t-m/m.ts',
      operations: count,
      operation: 'message',
    },
  ],
};
