import { describe, expect, it } from 'vitest';
import { decodeElement, encodeElement, type EncodedElement } from '../inline';

function encodedParagraph(): EncodedElement {
  const encoded = encodeElement({
    type: 'paragraph',
    children: [
      { type: 'text', text: 'Read ', format: 0 },
      {
        type: 'link',
        url: 'https://example.com',
        children: [{ type: 'text', text: 'docs', format: 0 }],
      },
    ],
  });
  if (!encoded) throw new Error('paragraph did not encode');
  return encoded;
}

describe('decodeElement', () => {
  it('rebuilds the link of a translation', () => {
    expect(
      decodeElement('Lisez <a data-gt-link-0="">doc</a>', encodedParagraph())
    ).toEqual({
      children: [
        expect.objectContaining({ type: 'text', text: 'Lisez ' }),
        expect.objectContaining({
          type: 'link',
          url: 'https://example.com',
          children: [expect.objectContaining({ type: 'text', text: 'doc' })],
        }),
      ],
    });
  });

  it('reports a negative link index as an unknown link', () => {
    expect(
      decodeElement(
        'Lisez <a data-gt-link-0="">doc</a><a data-gt-link--1="">x</a>',
        encodedParagraph()
      )
    ).toEqual({ problems: ['unknown link'] });
  });

  it('reports a negative text style index as an unknown text style', () => {
    expect(
      decodeElement(
        'Lisez <a data-gt-link-0="">doc</a><span data-gt-text--1="">x</span>',
        encodedParagraph()
      )
    ).toEqual({ problems: ['unknown text style'] });
  });

  it.each([
    ['link', '<a data-gt-link--1=""></a>', 'unknown link'],
    [
      'text style',
      '<span data-gt-text--1=""><br></span>',
      'unknown text style',
    ],
  ])(
    'reports a negative %s index on an element without text',
    (_, html, problem) => {
      expect(
        decodeElement(
          `Lisez <a data-gt-link-0="">doc</a>${html}`,
          encodedParagraph()
        )
      ).toEqual({
        problems: [problem],
      });
    }
  );
});
