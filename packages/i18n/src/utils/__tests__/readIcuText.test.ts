import { icuToMessage } from '@generaltranslation/icu/convert';
import { describe, expect, it } from 'vitest';
import { readIcuText } from '../readIcuText';

describe('readIcuText', () => {
  it.each([
    ['Enregistrer', 'Enregistrer'],
    ["L'enregistrement", "L'enregistrement"],
    ["L''enregistrement", "L'enregistrement"],
    ["'{'Enregistrer'}'", '{Enregistrer}'],
    ["Voir '<b>'", 'Voir <b>'],
    ["'{a''b}' fin", "{a'b} fin"],
    ["'{ouvert", '{ouvert'],
  ])('reads %j as %j', (icu, text) => {
    expect(readIcuText(icu)).toBe(text);
  });

  it('reads every ICU string without placeholders as ICU does', () => {
    const alphabet = ['a', "'", '{', '}', '<', '>', '/', '#', ' '];
    let icus = [''];
    for (let length = 1; length <= 5; length++) {
      icus = icus.flatMap((icu) => alphabet.map((char) => icu + char));
      for (const icu of icus) {
        let tree;
        try {
          tree = icuToMessage(icu).tree;
        } catch {
          continue;
        }
        if (typeof tree === 'string') expect(readIcuText(icu), icu).toBe(tree);
      }
    }
  });
});
