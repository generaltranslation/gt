import { T as Translate, Var as Value } from 'gt-react';

export default function TImportedUnderAnotherName() {
  const name = 'Ada';
  return (
    <div>
      <Translate>Imported under another name</Translate>
      <Translate context="greeting">
        Hello, <Value>{name}</Value>
      </Translate>
    </div>
  );
}
