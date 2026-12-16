import {
  updateGlobalTranslationsSnapshot,
  type TranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { createGtNextDiagnostic } from '../errors/diagnostics';

type Index = { locale: string; imports: Record<string, string> };
let current: Index | undefined;
const requests = new Map<string, Promise<void>>();

export function registerImports(index: Index) {
  if (
    current &&
    (current.locale !== index.locale ||
      (current.imports !== index.imports &&
        JSON.stringify(current.imports) !== JSON.stringify(index.imports)))
  ) {
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened:
          'Translation chunks require one fixed locale and catalog per document',
      })
    );
  }
  current = index;
}

async function load(locale: string, digest: string) {
  // Fetch integrity uses padded base64 while the filename uses its URL-safe spelling.
  const response = await fetch('/_next/static/gt/' + digest + '.json', {
    integrity:
      'sha256-' + digest.replaceAll('-', '+').replaceAll('_', '/') + '=',
  });
  if (!response.ok)
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened: 'Could not load translation chunk',
        details: digest,
      })
    );
  const table: TranslationsSnapshot[string] = await response.json();
  updateGlobalTranslationsSnapshot({ [locale]: table });
}

export async function joinChunk<T>(site: string, code: Promise<T>): Promise<T> {
  const digest = current?.imports[site];
  if (!current || !digest) return code;
  let request = requests.get(digest);
  if (!request) {
    request = load(current.locale, digest).catch((error: unknown) => {
      requests.delete(digest);
      throw error;
    });
    requests.set(digest, request);
  }
  const [value] = await Promise.all([code, request]);
  return value;
}
