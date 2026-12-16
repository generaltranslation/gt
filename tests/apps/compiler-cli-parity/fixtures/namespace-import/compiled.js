// What the automatic JSX runtime makes of ../../src/cases/namespace-import/index.tsx and ./shadowed.tsx
import { jsx, jsxs } from 'react/jsx-runtime';
import * as GT from 'gt-react';
import { Num as Amount } from 'gt-react';
import { Var } from './ui';
import { describeCount } from './describeCount';

export function Greeting() {
  return jsx(GT.T, { context: 'greeting', children: 'Hello' });
}

export function Plan({ plan, count }) {
  return jsx(GT.Branch, {
    branch: plan,
    pro: jsx(Amount, { children: count }),
    team: jsx(Var, { children: 'seats' }),
    children: 'Free',
  });
}

export function Inbox({ name }) {
  return jsxs(GT.T, {
    children: ['Hello, ', jsx(GT.Var, { children: name }), '!'],
  });
}

export function Pricing({ plan }) {
  return jsx(GT.T, {
    children: jsx(GT.Branch, { branch: plan, pro: 'Paid', basic: 'Free' }),
  });
}

export function Editor() {
  return jsxs('p', { children: ['Hello ', jsx(Var, { children: 'editor' })] });
}

export function Items({ count }) {
  return jsxs('p', {
    children: [
      'You have ',
      jsx(GT.Derive, { children: describeCount(count) }),
    ],
  });
}

export function Shadowed({ GT }) {
  return jsx(GT.T, { children: 'Welcome' });
}
