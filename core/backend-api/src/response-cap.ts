/**
 * Size limits for what another server answers. The other end decides how much
 * it sends, so it must never decide how much memory this pod uses.
 */

/**
 * The response with its body cut off at `maxBytes`: reading more fails. The
 * limit counts decompressed bytes. Wrap every response of an outgoing call
 * before reading it with `text()` / `json()`.
 */
export function withBoundedBody({
  response,
  maxBytes,
}: {
  response: Response;
  maxBytes: number;
}): Response {
  // A 204/205/304 cannot be rebuilt with a body.
  if (!response.body || [204, 205, 304].includes(response.status)) return response;
  const reader = response.body.getReader();
  let read = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) return controller.close();
      read += value.byteLength;
      if (read > maxBytes) {
        await reader.cancel();
        controller.error(new Error("The answer is too large"));
        return;
      }
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * The first `maxBytes` of a response body as text, for an answer that is only
 * recorded or shown: the rest is dropped instead of failing the call.
 */
export async function readTruncatedText({
  response,
  maxBytes,
}: {
  response: Response;
  maxBytes: number;
}): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: "", truncated: false };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { text: text + decoder.decode(), truncated: false };
    const room = maxBytes - read;
    if (value.byteLength > room) {
      await reader.cancel();
      return {
        text: text + decoder.decode(value.subarray(0, room)),
        truncated: true,
      };
    }
    read += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
}
