import {
  GtInternalSnapshotProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import { getClientReload } from '../setup/initializeGT.client';

export function GTProvider(props: SharedGTProviderProps) {
  return <GtInternalSnapshotProvider {...props} _reload={getClientReload()} />;
}
