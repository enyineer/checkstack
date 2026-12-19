import { createORPCClient } from "@orpc/client";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import type { InferClient } from "@checkstack/common";
import { TriageApi } from "@checkstack/triage-common";
import { REST_URL } from "../config.ts";

/** Triage is not part of `@checkstack/sdk`: talk to it through its own contract. */
function createTriageClient({
  cookie,
}: {
  cookie: string;
}): InferClient<typeof TriageApi> {
  const link = new OpenAPILink(
    { triage: TriageApi.contract },
    { url: REST_URL, headers: () => ({ cookie }) },
  );
  const root = createORPCClient(link) as unknown as {
    triage: InferClient<typeof TriageApi>;
  };
  return root.triage;
}

/**
 * The follow-ups of Home's task strip: an acknowledged system and a snoozed
 * one. Both go through the real triage RPCs, so they carry the issue
 * fingerprint of the seeded world. Run AFTER the history is written: an
 * acknowledgement clears itself when the system's problems change.
 */
export async function seedHomeFollowUps({
  cookie,
  acknowledgedSystemId,
  snoozedSystemId,
}: {
  cookie: string;
  acknowledgedSystemId: string;
  snoozedSystemId: string;
}): Promise<void> {
  const triage = createTriageClient({ cookie });
  await triage.acknowledgeSystem({
    systemId: acknowledgedSystemId,
    note: "Looking at the 5xx spike",
  });
  await triage.snoozeSystem({
    systemId: snoozedSystemId,
    until: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
  });
}
