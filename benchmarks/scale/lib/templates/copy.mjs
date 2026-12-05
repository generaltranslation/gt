import {
  ADJECTIVES,
  QUALIFIERS,
  STATUS_PHRASES,
  TAILS,
  VERBS,
} from './words.mjs';

const MAX_ATTEMPTS = 40;

export function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function pluralize(noun) {
  if (/[^aeiou]y$/.test(noun)) return `${noun.slice(0, -1)}ies`;
  if (/(s|x|ch|sh)$/.test(noun)) return `${noun}es`;
  return `${noun}s`;
}

export function humanize(pascalName) {
  return pascalName.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

export function stringSignature(text, context = '') {
  return `str:${context}:${text}`;
}

export function jsxSignature(lines) {
  return `jsx:${lines.join('\n')}`;
}

export function createCopy(rng) {
  const signatures = new Set();

  const unique = (build) => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const qualifier =
        attempt < MAX_ATTEMPTS / 2
          ? ''
          : ` ${rng.pick(QUALIFIERS)} ${rng.pick(QUALIFIERS)}`;
      const { signature, value } = build(qualifier);
      if (!signatures.has(signature)) {
        signatures.add(signature);
        return value;
      }
    }
    throw new Error('Could not generate unique copy; widen the word banks.');
  };

  const claim = (signature) => {
    if (signatures.has(signature)) return false;
    signatures.add(signature);
    return true;
  };

  const verb = () => rng.pick(VERBS);
  const adjective = () => rng.pick(ADJECTIVES);
  const tail = () => rng.pick(TAILS);
  const status = () => rng.pick(STATUS_PHRASES);

  return {
    unique,
    claim,
    verb,
    adjective,
    tail,
    status,
    get size() {
      return signatures.size;
    },
    sentence: (label, noun) =>
      rng.pick([
        () =>
          `${verb()} ${adjective()} ${pluralize(noun)} ${tail()} in the ${label}.`,
        () =>
          `The ${label} ${status()} and lists ${adjective()} ${pluralize(noun)}.`,
        () =>
          `Every ${adjective()} ${noun} in the ${label} ${status()} ${tail()}.`,
      ])(),
    heading: (label, noun) =>
      rng.pick([
        () => `${capitalize(adjective())} ${pluralize(noun)} in the ${label}`,
        () => `${verb()} the ${label} ${pluralize(noun)}`,
        () => `${capitalize(label)} for ${adjective()} ${pluralize(noun)}`,
      ])(),
    action: (label, noun) =>
      `${verb()} ${adjective()} ${pluralize(noun)} from the ${label}`,
  };
}
