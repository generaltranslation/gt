// Adapted from https://github.com/sanity-io/sanity-naive-html-serializer
import { htmlToBlocks } from '@portabletext/block-tools';
import { Schema } from '@sanity/schema';
import { ObjectField, PortableTextSpan, PortableTextTextBlock } from 'sanity';

const defaultSchema = Schema.compile({
  name: 'default',
  types: [
    {
      type: 'object',
      name: 'default',
      fields: [
        {
          name: 'block',
          type: 'array',
          of: [{ type: 'block' }],
        },
      ],
    },
  ],
});

export const blockContentType = defaultSchema
  .get('default')
  .fields.find((field: ObjectField) => field.name === 'block').type;

//helper to handle messy input -- take advantage
//of blockTools' sanitizing behavior for single strings
export const preprocess = (html: string): string => {
  const intermediateBlocks = htmlToBlocks(
    `<p>${html}</p>`,
    blockContentType
  ) as PortableTextTextBlock<PortableTextSpan>[];
  const firstSpan = intermediateBlocks[0]?.children[0];
  if (!firstSpan) {
    throw new Error(`Error parsing string '${html}'`);
  }
  return firstSpan.text;
};
