import { GTSegment } from 'gt-next/experimental/chunks';
import { Preferences } from './Preferences';

export default function SettingsPage() {
  return (
    <GTSegment id='app/settings/page'>
      <Preferences />
    </GTSegment>
  );
}
