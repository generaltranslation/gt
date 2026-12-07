import { T, Branch } from 'gt-react';
import { CoreGreeting } from './core';
import { Var } from './ui';

function Greeting({ plan, name }: { plan: string; name: string }) {
  return <Branch branch={plan}>Hello {name}</Branch>;
}

function Seats({ plan, n }: { plan: string; n: number }) {
  return (
    <Branch branch={plan} pro={n}>
      Free {n}
    </Branch>
  );
}

function Editor() {
  return (
    <T>
      Hello <Var>editor</Var>
    </T>
  );
}

function Plan({ plan }: { plan: string }) {
  return (
    <T>
      <Branch branch={plan} pro={<strong>Paid plan</strong>}>
        Free
      </Branch>
    </T>
  );
}

export default function NamedImportHashes() {
  return (
    <div>
      <Greeting plan='free' name='Ada' />
      <Seats plan='free' n={3} />
      <Editor />
      <Plan plan='pro' />
      <CoreGreeting />
    </div>
  );
}
