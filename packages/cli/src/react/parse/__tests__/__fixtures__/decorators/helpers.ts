function mark(..._args: unknown[]): void {}

@mark
export class Helpers {}

export function getSubject(kind: string) {
  return kind === 'a' ? 'the boy' : 'the girl';
}
export function getPlace(kind: string) {
  if (kind === 'x') return 'the park';
  return 'the beach';
}
export function getTone(kind: string) {
  return kind === 'a' ? 'formal' : 'casual';
}
export const TONES = { a: 'warm', b: 'cool' };
