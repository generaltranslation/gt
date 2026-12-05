// A doubled apostrophe, or an apostrophe that quotes ICU syntax up to the next
// lone apostrophe or the end.
const ICU_QUOTE = /'(?:'|([{}<>](?:[^']|'')*)'?)/g;

/**
 * Reads text written as an ICU string without placeholders, as ICU does: a
 * message tree of text shares its key with that ICU string, so its
 * translation may be one.
 */
export function readIcuText(icu: string): string {
  return icu.includes("'")
    ? icu.replace(
        ICU_QUOTE,
        (_quote, quoted: string | undefined) =>
          quoted?.replace(/''/g, "'") ?? "'"
      )
    : icu;
}
