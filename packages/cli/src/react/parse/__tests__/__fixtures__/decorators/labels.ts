function mark(..._args: unknown[]): void {}

@mark
export class Labels {}

export function makeLabels(t: (s: TemplateStringsArray) => string) {
  return [t`Label from a file with a decorated class`];
}
