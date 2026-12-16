import { describe, expect, it } from 'vitest';
import {
  countRenderedTranslations,
  pseudoTranslate,
  translationMarker as mark,
  type Json,
} from '../pseudoTranslate.ts';

describe('pseudoTranslate', () => {
  it.each<[string, Json, Json]>([
    [
      'a message tree, keeping its placeholders',
      ['Hi ', ['name'], ', you owe ', ['total', 'number', 'currency'], '.'],
      [
        `${mark}Hi `,
        ['name'],
        ', you owe ',
        ['total', 'number', 'currency'],
        '.',
      ],
    ],
    [
      'every branch of a leading plural',
      [['count', 'plural', { one: 'One file', other: [0, ' files'] }], ' left'],
      [
        [
          'count',
          'plural',
          { one: `${mark}One file`, other: [0, `${mark} files`] },
        ],
        ' left',
      ],
    ],
    [
      'the content of a leading tag',
      [['b', 'tag', 'Bold'], ' text'],
      [['b', 'tag', `${mark}Bold`], ' text'],
    ],
    [
      '<T> content, nested in its first element, keeping variables',
      {
        t: 'p',
        i: 1,
        c: [{ t: 'b', i: 2, c: 'New' }, ' for ', { i: 3, v: 'v' }],
      },
      {
        t: 'p',
        i: 1,
        c: [{ t: 'b', i: 2, c: `${mark}New` }, ' for ', { i: 3, v: 'v' }],
      },
    ],
    ['an entry without text', [['name']], [['name']]],
  ])('marks the first text of %s once', (_, entry, expected) => {
    expect(pseudoTranslate({ hash: entry })).toEqual({ hash: expected });
  });
});

describe('countRenderedTranslations', () => {
  it('counts rendered text and not a catalog serialized into scripts', () => {
    const html = [
      `<p>${mark}Hello</p><p>Goodbye</p>`,
      `<script>self.__next_f.push([1,"${mark}Goodbye"])</script>`,
      `<script type="application/json" data-gt-translations>{"a":"${mark}Goodbye"}</script>`,
    ].join('');
    expect(countRenderedTranslations(html)).toBe(1);
  });

  it.each([
    [
      'text inside a nested template',
      `<template><template></template>${mark}Hidden</template><p>${mark}Hello</p>`,
    ],
    [
      'a tag whose name only contains <script',
      `<scr<script>ipt>${mark}Visible</script>`,
    ],
  ])('counts what a browser renders for %s', (_, html) => {
    expect(countRenderedTranslations(html)).toBe(1);
  });
});
