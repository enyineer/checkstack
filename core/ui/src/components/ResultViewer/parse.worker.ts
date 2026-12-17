/**
 * Web Worker: parses a large body (JSON / XML) off the main thread so a
 * multi-megabyte response never blocks input. Message in:
 * `{ id, text, contentType? }`; message out: `{ id, parsed }`.
 */
import { parseBody } from "./tree.logic";
import { loadXmlCodec } from "./xml-codec";

interface ParseRequest {
  id: number;
  text: string;
  contentType?: string;
}

const scope = globalThis as unknown as {
  addEventListener: (type: "message", listener: (event: MessageEvent<ParseRequest>) => void) => void;
  postMessage: (message: unknown) => void;
};

scope.addEventListener("message", (event) => {
  const { id, text, contentType } = event.data;
  // The XML parser loads lazily; make sure it is ready before parsing.
  void loadXmlCodec().then(() => {
    scope.postMessage({ id, parsed: parseBody({ text, contentType }) });
  });
});
