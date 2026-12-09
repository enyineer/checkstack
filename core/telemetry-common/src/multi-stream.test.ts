import { describe, expect, it } from "bun:test";
import {
  MAX_COUNTED_STREAMS,
  MAX_SCOPED_STREAMS,
  streamMatchesEnvironment,
  STREAM_SCOPE_LIST_KEY,
  decideStreamReadScope,
  resolveStreamScopeCandidates,
  streamReadPrincipalFromContext,
  type StreamReadContext,
} from "./multi-stream";

/**
 * Behavioural drift guard for the handler-enforced multi-stream read
 * authorization (rlac.md: "behavioral tests are the drift guard"). The
 * middleware's `filterReadableIds` hook is simulated per principal kind:
 * a global read rule returns every id, a team grant returns the granted ids,
 * neither returns none, and a service never consults it.
 */

const ALL = ["s1", "s2", "s3"];

function contextFor(
  kind: "global" | "team" | "neither" | "service" | "no-hook",
): StreamReadContext {
  if (kind === "service") return { user: { type: "service" } };
  if (kind === "no-hook") return { user: { type: "user" } };
  const granted = kind === "global" ? ALL : kind === "team" ? ["s2"] : [];
  return {
    user: { type: "user" },
    listAccess: {
      [STREAM_SCOPE_LIST_KEY]: {
        filterReadableIds: async ({ ids }) =>
          ids.filter((id) => granted.includes(id)),
      },
    },
  };
}

async function decide(
  kind: Parameters<typeof contextFor>[0],
  explicitIds: string[] = [],
) {
  return decideStreamReadScope({
    principal: streamReadPrincipalFromContext({ context: contextFor(kind) }),
    candidateIds: ALL,
    explicitIds,
  });
}

describe("decideStreamReadScope", () => {
  it("a global read-rule holder reads every candidate", async () => {
    const decision = await decide("global");
    expect(decision.authorizedIds).toEqual(ALL);
    expect(decision.deniedIds).toEqual([]);
  });

  it("a team-grant holder reads only the granted streams", async () => {
    const decision = await decide("team", ["s1", "s2"]);
    expect(decision.authorizedIds).toEqual(["s2"]);
    expect(decision.deniedIds).toEqual(["s1"]);
  });

  it("a caller with neither a rule nor a grant reads nothing", async () => {
    const decision = await decide("neither", ["s3"]);
    expect(decision.authorizedIds).toEqual([]);
    expect(decision.deniedIds).toEqual(["s3"]);
  });

  it("a service reads every candidate without consulting grants", async () => {
    const decision = await decide("service");
    expect(decision.authorizedIds).toEqual(ALL);
  });

  it("fails closed when the read-visibility hook is missing", async () => {
    const decision = await decide("no-hook", ["s1"]);
    expect(decision.authorizedIds).toEqual([]);
    expect(decision.deniedIds).toEqual(["s1"]);
  });

  it("never reports an implicit (unnamed) stream as denied", async () => {
    const decision = await decide("team");
    expect(decision.deniedIds).toEqual([]);
  });

  it("caps the scope and flags truncation", async () => {
    const many = Array.from({ length: MAX_SCOPED_STREAMS + 3 }, (_, i) => `x${i}`);
    const decision = await decideStreamReadScope({
      principal: { kind: "service" },
      candidateIds: many,
      explicitIds: [],
    });
    expect(decision.authorizedIds).toHaveLength(MAX_SCOPED_STREAMS);
    expect(decision.truncated).toBe(true);
  });
});

describe("resolveStreamScopeCandidates", () => {
  const streams = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ];
  const links = [
    { streamId: "a", systemId: "sys1" },
    { streamId: "c", systemId: "sys2" },
  ];

  it("returns every stream for an empty scope", () => {
    expect(resolveStreamScopeCandidates({ scope: {}, streams, links })).toEqual(
      streams,
    );
  });

  it("narrows to explicit streams, dropping unknown ids", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { streamIds: ["c", "zzz"] },
        streams,
        links,
      }).map((s) => s.id),
    ).toEqual(["c"]);
  });

  it("narrows to streams linked to the systems", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { systemIds: ["sys1", "sys2"] },
        streams,
        links,
      }).map((s) => s.id),
    ).toEqual(["a", "c"]);
  });

  it("intersects streams and systems when both are set", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { streamIds: ["a", "b"], systemIds: ["sys2"] },
        streams,
        links,
      }),
    ).toEqual([]);
  });
});

describe("environment filter", () => {
  const streams = [
    { id: "prod", name: "Prod", environmentId: "env-prod" },
    { id: "stage", name: "Stage", environmentId: "env-stage" },
    { id: "none", name: "None", environmentId: null },
    { id: "legacy", name: "Legacy" },
  ];

  it("keeps the selected environment plus streams with no environment", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { environmentId: "env-prod" },
        streams,
        links: [],
      }).map((s) => s.id),
    ).toEqual(["prod", "none", "legacy"]);
  });

  it("shows every stream when no environment is selected (unset picker)", () => {
    expect(
      resolveStreamScopeCandidates({ scope: {}, streams, links: [] }).map(
        (s) => s.id,
      ),
    ).toEqual(["prod", "stage", "none", "legacy"]);
  });

  it("hides streams of other environments only", () => {
    expect(
      streamMatchesEnvironment({
        streamEnvironmentId: "env-stage",
        selectedEnvironmentId: "env-prod",
      }),
    ).toBe(false);
    expect(
      streamMatchesEnvironment({
        streamEnvironmentId: null,
        selectedEnvironmentId: "env-prod",
      }),
    ).toBe(true);
  });

  it("composes with explicit stream ids (a hidden stream is simply absent)", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { environmentId: "env-prod", streamIds: ["stage", "none"] },
        streams,
        links: [],
      }).map((s) => s.id),
    ).toEqual(["none"]);
  });

  it("does not leak the environment id into the result streams", () => {
    const [first] = resolveStreamScopeCandidates({
      scope: {},
      streams,
      links: [],
    });
    expect(first).toEqual({ id: "prod", name: "Prod" });
  });
});

describe("count scope cap", () => {
  it("lets a count read cover more streams than a row read", async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
    const decision = await decideStreamReadScope({
      principal: { kind: "service" },
      candidateIds: ids,
      explicitIds: [],
      max: MAX_COUNTED_STREAMS,
    });
    expect(decision.authorizedIds).toHaveLength(200);
    expect(decision.truncated).toBe(false);
  });
});
