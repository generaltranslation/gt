export function getSubject(kind: string) {
  return kind === 'a' ? 'the boy' : 'the girl';
}
export function getPlace(kind: string) {
  if (kind === 'x') return 'the park';
  return 'the beach';
}
