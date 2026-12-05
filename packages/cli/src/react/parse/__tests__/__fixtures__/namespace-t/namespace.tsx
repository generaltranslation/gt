import * as GT from 'gt-next';

export function Inbox({ name, count, plan }) {
  return (
    <div>
      <GT.T id='inbox-greeting' context='A greeting at the top of the inbox'>
        Hello, <GT.Var>{name}</GT.Var>!
      </GT.T>
      <GT.T>
        You have <GT.Num>{count}</GT.Num> new messages.
      </GT.T>
      <GT.T>
        <GT.Branch branch={plan} pro={<b>Pro plan</b>}>
          Free plan
        </GT.Branch>
      </GT.T>
    </div>
  );
}
