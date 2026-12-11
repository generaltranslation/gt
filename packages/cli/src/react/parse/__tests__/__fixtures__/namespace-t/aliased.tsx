import { T as Translate, Var, Num, Branch } from 'gt-next';

export function Inbox({ name, count, plan }) {
  return (
    <div>
      <Translate
        id='inbox-greeting'
        context='A greeting at the top of the inbox'
      >
        Hello, <Var>{name}</Var>!
      </Translate>
      <Translate>
        You have <Num>{count}</Num> new messages.
      </Translate>
      <Translate>
        <Branch branch={plan} pro={<b>Pro plan</b>}>
          Free plan
        </Branch>
      </Translate>
    </div>
  );
}
