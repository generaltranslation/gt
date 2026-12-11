import { initializeGTServer } from '../setup/initGT.server';

// A page can render before any other gt-next server entry has loaded.
initializeGTServer();

export { GtSegment } from '../provider/PlacedSegment';
