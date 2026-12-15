import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const { mockGTSegment } = vi.hoisted(() => ({
  mockGTSegment: vi.fn(() => null),
}));

vi.mock('gt-react', () => ({
  GTSegment: mockGTSegment,
  useLocale: () => 'fr',
}));

describe('ClientGTSegment', () => {
  it('keeps the client boundary with an empty table for an ID alone', async () => {
    const { ClientGTSegment } = await import('../ClientGTSegment');

    renderToString(
      <ClientGTSegment _experimentalSegmentId='cart'>content</ClientGTSegment>
    );

    expect(mockGTSegment).toHaveBeenCalledWith(
      { locale: 'fr', translations: {}, children: 'content' },
      undefined
    );
  });

  it('renders the React GTSegment with the current locale', async () => {
    const { ClientGTSegment } = await import('../ClientGTSegment');

    renderToString(
      <ClientGTSegment translations={{ hash: 'Salut' }}>
        content
      </ClientGTSegment>
    );

    expect(mockGTSegment).toHaveBeenCalledWith(
      expect.objectContaining({
        locale: 'fr',
        translations: { hash: 'Salut' },
        children: 'content',
      }),
      undefined
    );
  });
});
