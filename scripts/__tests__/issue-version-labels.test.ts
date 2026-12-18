import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  issueVersionLabels,
  issueLabelChanges,
} from '../issue-version-labels.mts';

function template(name: 'general' | 'library') {
  return readFileSync(
    new URL(`../../.github/ISSUE_TEMPLATE/${name}.md`, import.meta.url),
    'utf8'
  ).replace(/^---[\s\S]*?---\s*/, '');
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
  const issue = {
    body: 'Affected packages: gt-react@12.1.0',
    labels: [{ name: 'pre-v12' }, { name: 'bug' }],
  };
  expect(
    issueLabelChanges(issue, 'Affected packages: gt-react@11.0.0')
  ).toEqual([
    { label: 'v12', add: true },
    { label: 'pre-v12', add: false },
  ]);
});

test('removes both version labels when the entire package field is deleted', () => {
  const issue = {
    body: '## Description\nA mixed report',
    labels: [{ name: 'pre-v12' }, { name: 'v12' }, { name: 'bug' }],
  };
  const previous = 'Affected packages: gt-next@12.0.0, gt-react@11.0.0';
  expect(issueLabelChanges(issue, previous)).toEqual([
    { label: 'v12', add: false },
    { label: 'pre-v12', add: false },
  ]);
});

test.each([
  template('general') + '\nAffected packages: gt-next@1.0.0',
  null,
  'Affected packages: gt-next@12.0.0',
])('leaves general and already labeled issues alone', (body) => {
  expect(
    issueLabelChanges({ body, labels: [{ name: 'v12' }] }, undefined)
  ).toEqual([]);
});
