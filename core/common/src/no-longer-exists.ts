/**
 * What to say when the record a caller asked for is not there: "This system no
 * longer exists." A record's id means nothing to a reader, so it stays out of
 * the sentence; put it in the error's `data` when a machine needs it.
 */
export function noLongerExistsText({ thing }: { thing: string }): string {
  return `This ${thing} no longer exists.`;
}
