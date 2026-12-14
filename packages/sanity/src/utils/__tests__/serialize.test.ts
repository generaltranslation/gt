// @vitest-environment jsdom

import { afterEach, describe, expect, test, vi } from 'vitest';
import type { SanityDocument } from 'sanity';
import { pluginConfig } from '../../adapter/core';
import {
  documentLevelArticle,
  schema,
} from '../../serialization/__tests__/helpers';
import { serializeDocument } from '../serialize';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('serializeDocument', () => {
  const article = documentLevelArticle as unknown as SanityDocument;
  const title = String(article.title);

  test.each(['getIgnoreFields', 'getPreserveFields'] as const)(
    'does not send %s matches for translation',
    (option) => {
      expect(serializeDocument(article, schema, 'en').content).toContain(title);

      vi.spyOn(pluginConfig, option).mockReturnValue([
        { fields: [{ property: '$.title' }] },
      ]);

      expect(serializeDocument(article, schema, 'en').content).not.toContain(
        title
      );
    }
  );
});
