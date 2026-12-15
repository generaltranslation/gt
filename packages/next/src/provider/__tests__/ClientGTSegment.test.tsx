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
  it('rejects experimental server scopes in a client component', async () => {
    const { ClientGTSegment } = await import('../ClientGTSegment');
    expect(() =>
      // @ts-expect-error JavaScript callers can bypass the server-only prop type.
      renderToString(<ClientGTSegment experimentalScope='route' />)
    ).toThrow('A client GTSegment requires a translations prop');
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
