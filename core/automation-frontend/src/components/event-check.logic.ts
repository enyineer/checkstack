export type ParsedEventPayload =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; error: string };

/** Parse the textarea of the event check: a JSON object, nothing else. */
export function parseEventPayloadText({
  text,
}: {
  text: string;
}): ParsedEventPayload {
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "The payload must be a JSON object." };
    }
    return { ok: true, payload: value as Record<string, unknown> };
  } catch {
    return { ok: false, error: "That is not valid JSON." };
  }
}
