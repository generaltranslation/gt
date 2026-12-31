import type { DataFormat } from '@generaltranslation/format';
import type { RuntimeFileFormat } from '@generaltranslation/api';

export type HashMetadata = {
  /** Disambiguates identical source strings and gives translators extra guidance. */
  context?: string;
  /** Target and maximum character length for the rendered translation. */
  maxChars?: number;
  /** Marks the message as requiring human review before publication. */
  requiresReview?: boolean;
  /** Content format folded into the hash. */
  dataFormat?: DataFormat;
  /** Runtime Markdown or MDX file format. */
  fileFormat?: RuntimeFileFormat;
};

/** The metadata a message tree is hashed with. */
export type MessageTreeHashMetadata = Pick<
  HashMetadata,
  'context' | 'maxChars' | 'requiresReview'
>;
