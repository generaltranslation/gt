import * as GT from 'gt-react';
import { Num as Amount } from 'gt-react';
import { Var } from './ui';
import { describeCount } from './describeCount';

function Greeting() {
  return <GT.T context='greeting'>Hello</GT.T>;
}

function Plan({ plan, count }: { plan: string; count: number }) {
  return (
    <GT.Branch
      branch={plan}
      pro={<Amount>{count}</Amount>}
      team={<Var>seats</Var>}
    >
      Free
    </GT.Branch>
  );
}

function Inbox({ name }: { name: string }) {
  return (
    <GT.T>
      Hello, <GT.Var>{name}</GT.Var>!
    </GT.T>
  );
}

function Pricing({ plan }: { plan: string }) {
  return (
    <GT.T>
      <GT.Branch branch={plan} pro='Paid' basic='Free' />
    </GT.T>
  );
}

function Editor() {
  return (
    <p>
      Hello <Var>editor</Var>
    </p>
  );
}

function Items({ count }: { count: number }) {
  return (
    <p>
      You have <GT.Derive>{describeCount(count)}</GT.Derive>
    </p>
  );
}

export default function NamespaceImport() {
  return (
    <div>
      <Greeting />
      <Plan plan='pro' count={3} />
      <Inbox name='Ada' />
      <Pricing plan='pro' />
      <Editor />
      <Items count={3} />
    </div>
  );
}
