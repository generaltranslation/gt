export default function ListInBraces() {
  const name = 'Ada';
  return (
    <div>
      <p>{['Listed between the tags, ', name]}</p>
      <p children={['Listed in the children prop, ', name]} />
      <p>Beside text: {[name, ' and ', name]}</p>
      <p>{['Listed with an assertion, ', name] as const}</p>
      <p>{'Text with an assertion' as const}</p>
      <p>{['With items React drops, ', false, null, undefined, name]}</p>
      <p>{['Asserted inside an item: ', -(2 as const)] as const}</p>
      <p>An operator that is not a sign: {typeof (42 as const)}</p>
      <p>The same without an assertion: {typeof 7}</p>
    </div>
  );
}
