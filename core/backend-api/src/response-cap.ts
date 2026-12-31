/**
 * Size limits for what another server answers. The other end decides how much
 * it sends, so it must never decide how much memory this pod uses.
 */

/**
 * The limit of every outgoing client that sets none of its own. Far above any
 * API answer, far below what a pod can hold.
 */
export const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

/**
 * The response with its body cut off at `maxBytes`: reading more fails. The
 * limit counts decompressed bytes. Wrap every response of an outgoing call
 * before reading it with `text()` / `json()`. `tooLarge` replaces the error a
 * reader gets at the limit.
 */
export function withBoundedBody({
  response,
  maxBytes,
  tooLarge = () => new Error("The answer is too large"),
}: {
  response: Response;
  maxBytes: number;
  tooLarge?: (args: { response: Response }) => Error;
}): Response {
  // A 101 or a 204/205/304 cannot be rebuilt with a body.
  if (!response.body || response.status < 200 || [204, 205, 304].includes(response.status)) {
    return response;
  }
  const reader = response.body.getReader();
  let read = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) return controller.close();
      read += value.byteLength;
      if (read > maxBytes) {
        await reader.cancel();
        controller.error(tooLarge({ response }));
        return;
      }
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  const bounded = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  // A rebuilt Response forgets where it came from.
  return Object.defineProperties(bounded, {
    url: { value: response.url },
    redirected: { value: response.redirected },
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

/**
 * `fetch` whose answer is limited to `maxResponseBytes`. Server code calls this
 * (or `createExternalFetch` / `createGuardedFetch`), never the global `fetch`:
 * `scripts/unbounded-response.test.ts` enforces it.
 */
export function createBoundedFetch({
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
  tooLarge,
}: {
  maxResponseBytes?: number;
  tooLarge?: (args: { response: Response }) => Error;
} = {}): typeof fetch {
  const bounded = async (input: RequestInfo | URL, init?: RequestInit) =>
    // Read at call time: tests and the trust wrapper replace the global.
    withBoundedBody({
      response: await fetch(input, init),
      maxBytes: maxResponseBytes,
      tooLarge,
    });
  return Object.assign(bounded, { preconnect: fetch.preconnect });
}

/** {@link createBoundedFetch} with the default limit. */
export const boundedFetch: typeof fetch = createBoundedFetch();
