import { T, Branch, Var as GtVar } from 'gt-react';
import { CoreGreeting } from './core';
import { Card, Var } from './ui';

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

function Mixed({ name }: { name: string }) {
  return (
    <T>
      Hello <GtVar>{name}</GtVar> and <Var>editor</Var>
    </T>
  );
}

function Role({ plan }: { plan: string }) {
  return (
    <T>
      <Branch branch={plan} pro={<Var>editor</Var>}>
        Free
      </Branch>
    </T>
  );
}

function Members({ plan, active }: { plan: string; active: boolean }) {
  return (
    <T>
      <Branch
        branch={plan}
        pro={<Card header={active && <span>Members only</span>}>Paid</Card>}
      >
        Free
      </Branch>
    </T>
  );
}

function MembersOnly({ plan, active }: { plan: string; active: boolean }) {
  return (
    <Branch
      branch={plan}
      pro={<div>{active && <span>Members only</span>}</div>}
    >
      Free
    </Branch>
  );
}

function Trial({ plan, active }: { plan: string; active: boolean }) {
  return (
    <Branch
      branch={plan}
      pro={<span>{active ? <b>Paid</b> : <i>Trial</i>}</span>}
    >
      Basic
    </Branch>
  );
}

function Badges({ plan, items }: { plan: string; items: string[] }) {
  return (
    <T>
      <Branch
        branch={plan}
        pro={
          <Card
            header={items.map((item) => (
              <span key={item}>Member badge</span>
            ))}
          >
            Paid
          </Card>
        }
      >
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
      <Mixed name='Ada' />
      <Role plan='pro' />
      <Members plan='pro' active />
      <MembersOnly plan='pro' active />
      <Trial plan='pro' active={false} />
      <Badges plan='pro' items={['a', 'b']} />
    </div>
  );
}
