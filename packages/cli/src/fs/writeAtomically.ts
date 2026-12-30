import fs from 'node:fs';

/** Replaces a file at once, so a reader or another writer never sees it half written. */
export function writeAtomically(filepath: string, text: string): void {
  const temporary = `${filepath}.${process.pid}-${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporary, text);
    fs.renameSync(temporary, filepath);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}
