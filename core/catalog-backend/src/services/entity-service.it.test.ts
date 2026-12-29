/**
 * Integration test (real Postgres) for the catalog EntityService.
 *
 * These pin SQL whose CORRECTNESS is the risk, not its branch logic: the
 * case-insensitive `lower(name)` uniqueness lookup and the compound
 * `(id AND systemId)` scoping on contact/link deletion that stops a manager of
 * one system from deleting another system's child rows by passing a foreign id.
 * `createMockDb()` returns canned empty results and so cannot prove any of this;
 * only a real database can.
 *
 * Gated behind `CHECKSTACK_IT=1` (via `isIntegrationEnabled()`), so the default
 * `bun test` lane skips the whole suite. The `integration` CI job sets the flag
 * and provides a Postgres service container; the connection comes from
 * `CHECKSTACK_IT_PG_URL`. See `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import type { TargetMembershipChange } from "../target-membership";
import { EntityService } from "./entity-service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())(
  "EntityService (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let service: EntityService;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = new EntityService(testDb.db);
    });

    afterAll(async () => {
      await testDb.dispose();
    });

    describe("getSystemByName (case-insensitive uniqueness lookup)", () => {
      it("matches regardless of case so 'Api' collides with 'api'", async () => {
        await service.createSystem({ name: "Api" });

        const lower = await service.getSystemByName("api");
        const upper = await service.getSystemByName("API");
        const exact = await service.getSystemByName("Api");

        expect(lower?.name).toBe("Api");
        expect(upper?.name).toBe("Api");
        expect(exact?.name).toBe("Api");
      });

      it("returns undefined when the name is free", async () => {
        const result = await service.getSystemByName("definitely-unused-name");
        expect(result).toBeUndefined();
      });
    });

    describe("deleteSystem", () => {
      it("reports that the system left its targets once the delete is committed", async () => {
        const reported: TargetMembershipChange[] = [];
        const reporting = new EntityService(testDb.db, {
          reportMembership: async (change) => {
            const [systemId = ""] = change.ids;
            expect(await service.getSystem(systemId)).toBeUndefined();
            reported.push(change);
          },
        });
        const system = await service.createSystem({ name: "Leaving" });
        const run = (id: string) =>
          reporting.inTransaction({ run: ({ store }) => store.deleteSystem(id) });
        expect(await run(system.id)).toBe(true);
        expect(await run(system.id)).toBe(false);
        expect(reported).toEqual([{ dimension: "systems", ids: [system.id] }]);
      });
    });

    describe("updateSystemMetadata", () => {
      it("keeps the keys of every concurrent merge", async () => {
        const system = await service.createSystem({
          name: "Merged",
          metadata: { tier: "gold" },
        });
        const keys = ["a", "b", "c", "d"];
        await Promise.all(
          keys.map((key) =>
            service.inTransaction({
              run: ({ store }) =>
                store.updateSystemMetadata({
                  id: system.id,
                  next: (current) => ({ ...current, [key]: true }),
                }),
            }),
          ),
        );
        expect((await service.getSystem(system.id))?.metadata).toEqual({
          tier: "gold",
          a: true,
          b: true,
          c: true,
          d: true,
        });
      });
    });

    describe("removeContact (compound id + systemId scoping)", () => {
      it("does not delete a contact when the systemId does not match", async () => {
        const owner = await service.createSystem({ name: "owner-sys" });
        const other = await service.createSystem({ name: "other-sys" });
        const contact = await service.addContact({
          systemId: owner.id,
          type: "mailbox",
          email: "oncall@example.test",
        });

        // Attacker passes the real contact id but a system they manage.
        const wrongScope = await service.removeContact({
          contactId: contact.id,
          systemId: other.id,
        });
        expect(wrongScope).toBeUndefined();

        // The contact still exists under its real owner.
        const stillThere = await service.getContactsForSystem(owner.id);
        expect(stillThere.map((c) => c.id)).toContain(contact.id);

        // Correct scope deletes it and returns the removed row.
        const removed = await service.removeContact({
          contactId: contact.id,
          systemId: owner.id,
        });
        expect(removed?.id).toBe(contact.id);

        const afterDelete = await service.getContactsForSystem(owner.id);
        expect(afterDelete.map((c) => c.id)).not.toContain(contact.id);
      });
    });

    describe("removeLink (compound id + systemId scoping)", () => {
      it("does not delete a link when the systemId does not match", async () => {
        const owner = await service.createSystem({ name: "link-owner-sys" });
        const other = await service.createSystem({ name: "link-other-sys" });
        const link = await service.addLink({
          systemId: owner.id,
          label: "Runbook",
          url: "https://runbook.example.test",
        });

        const wrongScope = await service.removeLink({
          linkId: link.id,
          systemId: other.id,
        });
        expect(wrongScope).toBeUndefined();

        const stillThere = await service.getLinksForSystem(owner.id);
        expect(stillThere.map((l) => l.id)).toContain(link.id);

        const removed = await service.removeLink({
          linkId: link.id,
          systemId: owner.id,
        });
        expect(removed?.id).toBe(link.id);

        const afterDelete = await service.getLinksForSystem(owner.id);
        expect(afterDelete.map((l) => l.id)).not.toContain(link.id);
      });
    });

    describe("setDefaultEnvironment (single org default)", () => {
      const defaults = async () =>
        (await service.getEnvironments())
          .filter((e) => e.isDefault)
          .map((e) => e.id);

      it("moves the default, keeps at most one, and clears it", async () => {
        const first = await service.createEnvironment({ name: "default-a" });
        const second = await service.createEnvironment({ name: "default-b" });
        expect(first.isDefault).toBe(false);

        await service.setDefaultEnvironment({ environmentId: first.id });
        expect(await defaults()).toEqual([first.id]);

        await service.setDefaultEnvironment({ environmentId: second.id });
        expect(await defaults()).toEqual([second.id]);

        // Setting the same default again is a no-op, not a unique violation.
        await service.setDefaultEnvironment({ environmentId: second.id });
        expect(await defaults()).toEqual([second.id]);

        await service.setDefaultEnvironment({ environmentId: null });
        expect(await defaults()).toEqual([]);
      });

      it("reports an unknown id and leaves the current default untouched", async () => {
        const env = await service.createEnvironment({ name: "default-c" });
        await service.setDefaultEnvironment({ environmentId: env.id });
        const result = await service.setDefaultEnvironment({
          environmentId: "does-not-exist",
        });
        expect(result.found).toBe(false);
        expect(await defaults()).toEqual([env.id]);
      });

      it("the partial unique index rejects a second default row", async () => {
        const a = await service.createEnvironment({ name: "default-d" });
        const b = await service.createEnvironment({ name: "default-e" });
        await service.setDefaultEnvironment({ environmentId: a.id });
        // A drizzle query is a thenable, not a Promise: run it inside an
        // async function so `expect(...).rejects` gets a real Promise.
        await expect(
          (async () => {
            await testDb.db
              .update(schema.environments)
              .set({ isDefault: true })
              .where(eq(schema.environments.id, b.id));
          })(),
        ).rejects.toThrow();
      });
    });
  },
);
