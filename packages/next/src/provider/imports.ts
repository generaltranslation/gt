import {
  updateGlobalTranslationsSnapshot,
  type TranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { createGlobalSingleton } from 'gt-i18n/internal';
import { createGtNextDiagnostic } from '../errors/diagnostics';

type Index = { locale: string; imports: Record<string, string> };

// A workspace dependency may import the join helper from a different copy of gt-next.
const registry = /* @__PURE__ */ createGlobalSingleton<
  Index & { requests: Map<string, Promise<void>> }
>({
  namespace: 'next',
  key: 'translationChunks',
  notInitialized: () =>
    createGtNextDiagnostic({
      severity: 'Error',
      whatHappened: 'The browser translation chunk index is unavailable',
    }),
});

export function registerImports(index: Index) {
  if (typeof window === 'undefined') return;
  if (!registry.isInitialized()) {
    registry.set({ ...index, requests: new Map() });
    return;
  }
  const current = registry.get();
  if (
    current.locale !== index.locale ||
    (current.imports !== index.imports &&
      JSON.stringify(current.imports) !== JSON.stringify(index.imports))
  ) {
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened:
          'Translation chunks require one fixed locale and catalog per document',
      })
    );
  }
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
  if (typeof window === 'undefined' || !registry.isInitialized()) return code;
  const { locale, imports, requests } = registry.get();
  const digest = imports[site];
  if (!digest) return code;
  let request = requests.get(digest);
  if (!request) {
    request = load(locale, digest).catch((error: unknown) => {
      requests.delete(digest);
      throw error;
    });
    requests.set(digest, request);
  }
  const [value] = await Promise.all([code, request]);
  return value;
}
