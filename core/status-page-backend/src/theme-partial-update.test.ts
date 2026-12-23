import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { UpdateStatusPageInputSchema } from "@checkstack/status-page-common";
import { StatusPageService } from "./service";
import type { StatusPageRow } from "./schema";

/**
 * `updateStatusPage` through its real input and the service's own `update`: a
 * theme change that names one field keeps the stored others.
 */
const STORED = {
  brandColorHsl: "210 80% 50%",
  logoUrl: "https://example.com/logo.png",
  mode: "dark",
};
const ROW = {
  id: "p1",
  slug: "acme",
  title: "Acme",
  visibility: "public",
  theme: STORED,
  draftLayout: [],
  publishedLayout: null,
  publishedAt: null,
  customDomain: null,
  customDomainToken: null,
  customDomainVerifiedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
} as unknown as StatusPageRow;

function serviceOver() {
  const sets: Array<Record<string, unknown>> = [];
  const chain = (rows: unknown[]) => {
    const c: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(rows).then(resolve),
      from: () => c,
      where: () => c,
      limit: () => Promise.resolve(rows),
      returning: () => Promise.resolve(rows),
      set: (values: Record<string, unknown>) => {
        sets.push(values);
        return c;
      },
    };
    return c;
  };
  const executor = () => ({
    select: () => chain([ROW]),
    update: () => chain([ROW]),
    insert: () => ({ values: () => chain([]) }),
  });
  const db = {
    ...executor(),
    transaction: async <R>(fn: (tx: unknown) => Promise<R>) => fn(executor()),
  };
  const noop = () => {};
  const service = new StatusPageService({
    db: db as never,
    registry: { register: noop, listSubscriptionCategories: () => [], get: () => undefined, list: () => [] } as never,
    rpcClient: { forPlugin: () => ({}) as never } as RpcClient,
    logger: { debug: noop, info: noop, warn: noop, error: noop } as unknown as Logger,
    txtResolver: async () => [],
    primaryHost: null,
  });
  return { service, sets };
}

const update = (theme: Record<string, unknown>): never =>
  UpdateStatusPageInputSchema.parse({ id: "11111111-1111-4111-8111-111111111111", theme }) as never;

describe("updateStatusPage keeps the theme fields it leaves out", () => {
  it("naming only the mode keeps the brand color and the logo", async () => {
    const { service, sets } = serviceOver();
    await service.update(update({ mode: "light" })).catch(() => {});
    expect(sets[0]!.theme).toEqual({ ...STORED, mode: "light" });
  });

  it("naming only the logo keeps the mode and the brand color", async () => {
    const { service, sets } = serviceOver();
    await service.update(update({ logoUrl: "https://example.com/new.png" })).catch(() => {});
    expect(sets[0]!.theme).toEqual({ ...STORED, logoUrl: "https://example.com/new.png" });
  });
});
