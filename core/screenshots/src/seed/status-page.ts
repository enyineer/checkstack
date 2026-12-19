import type { CheckstackClient } from "@checkstack/sdk";

/** Slug of the seeded public status page (`/statuspage/view/<slug>`). */
export const STATUS_PAGE_SLUG = "acme";

/**
 * Publish a public status page over the customer-facing systems: the overall
 * banner, the active incident with its updates, per-service status with uptime,
 * and upcoming maintenance. The seeded major incident on checkout makes the
 * page show the same verdict the signed-in app does (not "All systems
 * operational").
 */
export async function seedStatusPage({
  client,
  systems,
}: {
  client: CheckstackClient;
  /** Public label -> system id, in display order. */
  systems: ReadonlyArray<{ systemId: string; label: string }>;
}): Promise<string> {
  const systemIds = systems.map((s) => s.systemId);
  const page = await client.statuspage.createStatusPage({
    title: "Acme status",
    slug: STATUS_PAGE_SLUG,
  });
  await client.statuspage.updateStatusPage({
    id: page.id,
    visibility: "public",
    draftLayout: [
      {
        id: crypto.randomUUID(),
        type: "statuspage.banner",
        config: { systemIds },
      },
      {
        id: crypto.randomUUID(),
        type: "statuspage.incidents",
        label: "Incidents",
        config: { systemIds, includePast: true, pastMaxAgeDays: 14 },
      },
      {
        id: crypto.randomUUID(),
        type: "statuspage.systemHealth",
        label: "Services",
        config: { items: systems, showUptime: true },
      },
      {
        id: crypto.randomUUID(),
        type: "statuspage.maintenance",
        label: "Scheduled maintenance",
        config: { systemIds },
      },
    ],
  });
  await client.statuspage.publishStatusPage({ id: page.id });
  return STATUS_PAGE_SLUG;
}
