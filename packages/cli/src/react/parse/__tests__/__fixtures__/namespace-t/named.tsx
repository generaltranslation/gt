import { T, Var, Num, Branch } from 'gt-next';

export function Inbox({ name, count, plan }) {
  return (
    <div>
      <T id='inbox-greeting' context='A greeting at the top of the inbox'>
        Hello, <Var>{name}</Var>!
      </T>
      <T>
        You have <Num>{count}</Num> new messages.
      </T>
      <T>
        <Branch branch={plan} pro={<b>Pro plan</b>}>
          Free plan
        </Branch>
      </T>
    </div>
  );
}
