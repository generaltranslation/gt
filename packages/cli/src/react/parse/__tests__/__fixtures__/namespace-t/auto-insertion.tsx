import * as GT from 'gt-react';
import { Var } from './ui';

export function Greeting() {
  return <GT.T context='greeting'>Hello</GT.T>;
}

export function Plan({ plan }) {
  return (
    <GT.Branch branch={plan} pro='Paid'>
      Free
    </GT.Branch>
  );
}

export function Inbox({ name }) {
  return (
    <GT.T>
      Hello, <GT.Var>{name}</GT.Var>!
    </GT.T>
  );
}

export function Editor() {
  return (
    <p>
      Hello <Var>editor</Var>
    </p>
  );
}

export function Shadowed({ GT }) {
  return <GT.T>Welcome</GT.T>;
}
