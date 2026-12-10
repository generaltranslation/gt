/** Whether extraction read another file, or a type, since the last take. */
let readOtherFiles = false;

export function noteCrossFileRead(): void {
  readOtherFiles = true;
}

/** Whether extraction read another file or a type since the last call. */
export function takeCrossFileRead(): boolean {
  const read = readOtherFiles;
  readOtherFiles = false;
  return read;
}
