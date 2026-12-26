import { useEffect, useMemo, useState } from "react";
import {
  needsXmlCodec,
  parseBody,
  WORKER_THRESHOLD_BYTES,
  type ParsedBody,
} from "./tree.logic";
import { loadXmlCodec } from "./xml-codec";

export type ParsedBodyState =
  | { status: "parsing" }
  | { status: "ready"; parsed: ParsedBody };

/** @perCopy ids of this copy's own worker requests. */
let nextRequestId = 0;

function canUseWorker(): boolean {
  return typeof Worker !== "undefined" && globalThis.window !== undefined;
}

/**
 * Parse a body for tree display. Small bodies parse synchronously; bodies
 * above {@link WORKER_THRESHOLD_BYTES} parse in a Web Worker (the viewer shows
 * a skeleton meanwhile). Without Worker support (tests, SSR) it parses inline.
 */
export function useParsedBody({
  text,
  contentType,
  enabled,
}: {
  text: string;
  contentType?: string;
  enabled: boolean;
}): ParsedBodyState {
  // An XML body needs the lazily loaded parser (xml-codec.ts): wait for it
  // ("parsing" skeleton) instead of showing the XML as text.
  const [, setCodecLoaded] = useState(false);
  const waitingForXml = enabled && needsXmlCodec({ text, contentType });
  useEffect(() => {
    if (waitingForXml) void loadXmlCodec().then(() => setCodecLoaded(true));
  }, [waitingForXml]);

  const offThread =
    enabled && !waitingForXml && text.length > WORKER_THRESHOLD_BYTES && canUseWorker();
  const inline = useMemo<ParsedBody | undefined>(
    () =>
      enabled && !offThread && !waitingForXml
        ? parseBody({ text, contentType })
        : undefined,
    [enabled, offThread, waitingForXml, text, contentType],
  );
  const [workerResult, setWorkerResult] = useState<
    { text: string; parsed: ParsedBody } | undefined
  >();

  useEffect(() => {
    if (!offThread) return;
    let worker: Worker | undefined;
    let cancelled = false;
    const id = ++nextRequestId;
    try {
      // Vite only bundles a worker whose URL is a "./"-relative literal; without
      // the prefix the production build leaves the worker unresolved.
      // eslint-disable-next-line unicorn/relative-url-style -- see above
      worker = new Worker(new URL("./parse.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.addEventListener("message", (event: MessageEvent<{ id: number; parsed: ParsedBody }>) => {
        if (cancelled || event.data.id !== id) return;
        setWorkerResult({ text, parsed: event.data.parsed });
        worker?.terminate();
      });
      worker.addEventListener("error", () => {
        if (cancelled) return;
        setWorkerResult({ text, parsed: parseBody({ text, contentType }) });
        worker?.terminate();
      });
      worker.postMessage({ id, text, contentType });
    } catch {
      setWorkerResult({ text, parsed: parseBody({ text, contentType }) });
    }
    return () => {
      cancelled = true;
      worker?.terminate();
    };
  }, [offThread, text, contentType]);

  if (!enabled) return { status: "ready", parsed: { format: "text" } };
  if (inline) return { status: "ready", parsed: inline };
  if (workerResult && workerResult.text === text) {
    return { status: "ready", parsed: workerResult.parsed };
  }
  return { status: "parsing" };
}
