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
  it('explains ID-only usage in a Client Component during development', async () => {
    const { ClientGTSegment } = await import('../ClientGTSegment');
    expect(() =>
      renderToString(
        // @ts-expect-error The shared Next declarations allow server-only props.
        <ClientGTSegment _experimentalSegmentId='cart' />
      )
    ).toThrow(/Server Component or pass translations/);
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
