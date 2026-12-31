import { describe, test, expect } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type {
  WidgetResolveContext,
  WidgetTypeDefinition,
} from "@checkstack/status-page-backend-api";
import { registerAnnouncementStatusWidgets } from "./status-page-widget";
import { stubRpcClient } from "@checkstack/test-utils-backend";

function capture(): WidgetTypeDefinition {
  let captured: WidgetTypeDefinition | undefined;
  registerAnnouncementStatusWidgets({
    register: (def) => {
      captured = def;
    },
  });
  if (!captured) throw new Error("no widget registered");
  return captured;
}

const now = new Date("2026-07-08T10:00:00.000Z");

/** A trusted client returning a mix of public + authenticated announcements. */
function ctxWith(
  announcements: Array<Record<string, unknown>>,
): WidgetResolveContext {
  return {
    rpcClient: stubRpcClient({
      forPlugin: () => ({
        getActiveAnnouncements: async () => ({ announcements }),
      }),
    }),
    cache: async ({ loader }) => loader(),
    locale: "en",
    now: new Date(),
  };
}

describe("announcements widget resolver", () => {
  test("filters to visibility 'all' and strips internal fields", async () => {
    const widget = capture();
    const result = (await widget.resolvePublic({
      config: { limit: 5 },
      ctx: ctxWith([
        {
          id: "a1",
          title: "Public notice",
          message: "hello",
          severity: "info",
          visibility: "all",
          displayMode: "banner",
          active: true,
          createdBy: "user-1",
          startsAt: now,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "a2",
          title: "Internal only",
          message: "secret",
          severity: "warning",
          visibility: "authenticated",
          displayMode: "dashboard",
          active: true,
          createdBy: "user-2",
          createdAt: now,
          updatedAt: now,
        },
      ]),
    })) as { announcements: Array<Record<string, unknown>> };

    expect(result.announcements).toHaveLength(1);
    const item = result.announcements[0];
    expect(item.title).toBe("Public notice");
    // No internal fields leak into the public DTO.
    expect(item).not.toHaveProperty("id");
    expect(item).not.toHaveProperty("createdBy");
    expect(item).not.toHaveProperty("visibility");
    expect(item).not.toHaveProperty("displayMode");
    // No status enum (must not roll into the page rollup).
    expect(item).not.toHaveProperty("status");
  });

  test("caps to the configured limit", async () => {
    const widget = capture();
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: `a${i}`,
      title: `n${i}`,
      message: "m",
      severity: "info",
      visibility: "all",
      displayMode: "banner",
      active: true,
      createdBy: "u",
      createdAt: now,
      updatedAt: now,
    }));
    const result = (await widget.resolvePublic({
      config: { limit: 3 },
      ctx: ctxWith(many),
    })) as { announcements: unknown[] };
    expect(result.announcements).toHaveLength(3);
  });

  test("binds no resources (instance-wide)", () => {
    expect(capture().boundResources({ limit: 5 })).toEqual([]);
  });

  // The announcement renderer ships in the announcement FRONTEND plugin, not the
  // status-page bundle. The minimal custom-domain public bundle loads no plugins,
  // so unless the widget declares its renderer remote the announcement block
  // renders NOTHING on a custom-domain status page (the reported bug). This locks
  // the declaration in so the block cannot silently regress to blank again.
  test("declares its frontend renderer remote for the custom-domain bundle", () => {
    expect(capture().rendererRemote).toBe("@checkstack/announcement-frontend");
  });
});
