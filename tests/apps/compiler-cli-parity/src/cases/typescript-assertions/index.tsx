import { T } from 'gt-react';

export default function TypeScriptAssertions() {
  return (
    <div>
      <T>{'Asserted as const' as const}</T>
      <T>{'Asserted with satisfies' satisfies string}</T>
      <T context={'menu' as const}>Asserted context</T>
      <T>
        Click <b children={'Open' as const} />
      </T>
    </div>
  );
}
