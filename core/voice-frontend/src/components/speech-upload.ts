import React from "react";
import { fetchApiRef, useOptionalApi } from "@checkstack/frontend-api";
import { extractErrorMessage } from "@checkstack/common";
import { pluginMetadata, SPEECH_UPLOAD_ROUTE } from "@checkstack/voice-common";

export type UploadOutcome = { ok: true } | { ok: false; message: string };

/** PUT one file to the speech upload route (streamed by the browser, verified by the server). */
export async function uploadSpeechFile({
  pluginFetch,
  entryId,
  sha256,
  data,
}: {
  pluginFetch: { fetch(path: string, init?: RequestInit): Promise<Response> };
  entryId: string;
  sha256: string;
  data: Blob;
}): Promise<UploadOutcome> {
  try {
    const response = await pluginFetch.fetch(
      `${SPEECH_UPLOAD_ROUTE}/${entryId}/${sha256}`,
      {
        method: "PUT",
        body: data,
        headers: { "Content-Type": "application/octet-stream" },
      },
    );
    if (response.ok) return { ok: true };
    const body: unknown = await response.json().catch(() => {});
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "string"
        ? body.error
        : `The server answered ${response.status}.`;
    return { ok: false, message };
  } catch (error) {
    return {
      ok: false,
      message: `The upload could not be sent: ${extractErrorMessage(error)}`,
    };
  }
}

/**
 * The upload function of the speech library page: PUTs the raw file to the
 * plugin's upload route through the platform's authenticated fetch.
 */
export function useSpeechUpload(): (args: {
  entryId: string;
  sha256: string;
  data: Blob;
}) => Promise<UploadOutcome> {
  const fetchApi = useOptionalApi(fetchApiRef);
  const pluginFetch = React.useMemo(
    () => fetchApi?.forPlugin(pluginMetadata.pluginId),
    [fetchApi],
  );
  return React.useCallback(
    async ({ entryId, sha256, data }) =>
      pluginFetch
        ? uploadSpeechFile({ pluginFetch, entryId, sha256, data })
        : { ok: false, message: "Uploading is not available here." },
    [pluginFetch],
  );
}
