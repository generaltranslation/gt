export function makeLabels(translate: (s: TemplateStringsArray) => string) {
  return [
    translate`Label from a file with no GT import`,
    translate`Second label`,
  ];
}
