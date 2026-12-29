/**
 * Every spelling of a secret this plugin itself can put into a request, and so
 * into a trace: as given, percent-encoded for a URL (a URL also encodes the
 * apostrophe that `encodeURIComponent` keeps), and escaped inside JSON text.
 * The masker matches text literally, so each form is masked on its own.
 */
export function secretForms({ value }: { value: string }): string[] {
  if (value === "") return [];
  const encoded = encodeURIComponent(value);
  return [
    ...new Set([
      value,
      encoded,
      encoded.replaceAll("'", "%27"),
      JSON.stringify(value).slice(1, -1),
    ]),
  ];
}
