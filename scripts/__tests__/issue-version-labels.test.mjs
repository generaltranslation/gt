import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import {
  issueVersionLabels,
  syncIssueLabels,
} from '../issue-version-labels.mjs';

function template(name) {
  return readFileSync(
    new URL(`../../.github/ISSUE_TEMPLATE/${name}.md`, import.meta.url),
    'utf8'
  ).split('---')[2];
}

test('only reads reported versions, ignoring template examples and reproduction details', () => {
  const body = template('library').replace(
    'Affected packages:',
    'Affected packages: gt-next@11.2.3'
  );
  expect(issueVersionLabels(body + '\nI upgraded to gt-next@12.0.0.')).toEqual(
    new Set(['pre-v12'])
  );
  expect(issueVersionLabels(template('library'))).toEqual(new Set());
});

test.each([
  ['gt@12.0.0, gt-react@12.0.1', ['v12']],
  ['gt@12.0.0\n\nThis worked on gt@11.0.0 before upgrading', ['v12']],
  [
    '\r\n- `@generaltranslation/compiler@12.1.0-samsara.1`\r\n- gt-next@11.0.0',
    ['v12', 'pre-v12'],
  ],
  ['generaltranslation@0.9.0, next@12.0.0', ['pre-v12']],
  ['react@11.0.0, gt-next@latest, gt@^12.0.0, gt@13.0.0', []],
])('classifies %s', (packages, expected) => {
  expect(issueVersionLabels(`Affected packages: ${packages}`)).toEqual(
    new Set(expected)
  );
});

test('changes only the two managed labels after a version edit', () => {
  const request = vi.fn().mockReturnValue({
    body: 'Affected packages: gt-react@12.1.0',
    labels: [{ name: 'pre-v12' }, { name: 'bug' }],
  });
  syncIssueLabels('/issues/1', request);
  expect(request.mock.calls).toEqual([
    ['/issues/1'],
    ['/issues/1/labels', '-f', 'labels[]=v12'],
    ['/issues/1/labels/pre-v12', '--method', 'DELETE'],
  ]);
});

test.each([
  template('general') + '\nAffected packages: gt-next@1.0.0',
  null,
  'Affected packages: gt-next@12.0.0',
])('leaves general and already labeled issues alone', (body) => {
  const request = vi.fn().mockReturnValue({ body, labels: [{ name: 'v12' }] });
  syncIssueLabels('/issues/1', request);
  expect(request.mock.calls).toEqual([['/issues/1']]);
});
