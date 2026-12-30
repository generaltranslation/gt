export interface HeadingInfo {
  depth: number;
  line: number;
  text: string;
  id?: string;
  marker?: string;
  ambiguous?: boolean;
  /** Columns delimiting the marker, or its insertion point before closing hashes. */
  start: number;
  end: number;
  setext: boolean;
}
