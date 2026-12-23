import { useEffect, useState } from "react";
import type { XMLBuilder, XMLParser } from "fast-xml-parser";

/**
 * Lazily loaded `fast-xml-parser` (~54 KB) for the result viewer. Only an XML
 * response body needs it, so it must not sit on the boot path of every page
 * that can show a health-check result.
 *
 * `parseBody` / the pretty-printer stay synchronous: they use the codec when it
 * is ready. Whoever is about to render or diff an XML body first awaits
 * {@link loadXmlCodec} (the viewer's `useParsedBody`, the parse worker,
 * {@link useXmlCodecReady}); until then an XML body is treated as plain text.
 */
export interface XmlCodec {
  parser: XMLParser;
  builder: XMLBuilder;
}

/** @perCopy a lazily loaded module. */
let codec: XmlCodec | undefined;
/** @perCopy a lazily loaded module. */
let loading: Promise<XmlCodec> | undefined;

export function loadXmlCodec(): Promise<XmlCodec> {
  loading ??= import("fast-xml-parser").then((module) => {
    const options = {
      ignoreAttributes: false,
      attributeNamePrefix: "@",
      textNodeName: "#text",
    };
    codec = {
      parser: new module.XMLParser({ ...options, parseTagValue: false }),
      builder: new module.XMLBuilder({ ...options, format: true }),
    };
    return codec;
  });
  return loading;
}

/** The codec, or `undefined` while it has not loaded yet. */
export function getXmlCodec(): XmlCodec | undefined {
  return codec;
}

/** Start loading the codec when `enabled`; true once it is ready. */
export function useXmlCodecReady({ enabled }: { enabled: boolean }): boolean {
  const [ready, setReady] = useState(codec !== undefined);
  useEffect(() => {
    if (!enabled || codec) return;
    let cancelled = false;
    void loadXmlCodec().then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return ready || codec !== undefined;
}
