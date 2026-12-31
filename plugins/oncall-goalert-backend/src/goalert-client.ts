import { boundedFetch } from "@checkstack/backend-api";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import type { ProviderShift } from "@checkstack/oncall-backend-api";
import {
  GOALERT_READ_QUERY,
  type GoAlertConnectionConfig,
} from "./connection-config";

const REQUEST_TIMEOUT_MS = 15_000;
/**
 * GoAlert answers from its own "now" and rounds shift edges to the minute, so
 * the request starts this far in the past: a start at or after "now" can lose
 * the shift in progress to clock skew or the rounding.
 */
const START_LOOKBACK_MS = 10 * 60_000;
/** A runaway pager must not loop forever on a misbehaving server. */
const MAX_SCHEDULE_PAGES = 50;
const PLACEHOLDER_ID = "00000000-0000-0000-0000-000000000000";

/** A GoAlert call failed in a way the caller can show a person. */
export class GoAlertError extends Error {
  constructor({
    message,
    kind,
  }: {
    message: string;
    kind: "unreachable" | "auth" | "query" | "request";
  }) {
    super(message);
    this.name = "GoAlertError";
    this.kind = kind;
  }
  readonly kind: "unreachable" | "auth" | "query" | "request";
}

const GraphQlResponseSchema = z.object({
  data: z.unknown().nullish(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        extensions: z
          .object({ code: z.string().optional() })
          .passthrough()
          .optional(),
      }),
    )
    .optional(),
});

const SchedulesDataSchema = z.object({
  schedules: z
    .object({
      nodes: z.array(z.object({ id: z.string(), name: z.string() })),
      pageInfo: z.object({
        hasNextPage: z.boolean(),
        endCursor: z.string().nullable(),
      }),
    })
    .optional(),
});

const ShiftsDataSchema = z.object({
  schedule: z
    .object({
      shifts: z.array(
        z.object({
          start: z.string(),
          end: z.string(),
          truncated: z.boolean().optional(),
          user: z.object({
            id: z.string(),
            name: z.string().nullable(),
            email: z.string().nullable().optional(),
          }),
        }),
      ),
    })
    .nullable()
    .optional(),
});

/** Strip a trailing slash so `${baseUrl}/api/...` never doubles it. */
export function normalizeBaseUrl({ baseUrl }: { baseUrl: string }): string {
  let end = baseUrl.length;
  while (end > 0 && baseUrl[end - 1] === "/") end -= 1;
  return baseUrl.slice(0, end);
}

function isNamedError({
  error,
  name,
}: {
  error: unknown;
  name: string;
}): boolean {
  return z.object({ name: z.literal(name) }).safeParse(error).success;
}

async function send({
  url,
  init,
  fetchImpl,
}: {
  url: string;
  init: RequestInit;
  fetchImpl: typeof fetch;
}): Promise<Response> {
  try {
    return await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "manual",
    });
  } catch (error) {
    const timedOut = isNamedError({ error, name: "TimeoutError" });
    throw new GoAlertError({
      kind: "unreachable",
      message: timedOut
        ? `GoAlert did not answer within ${REQUEST_TIMEOUT_MS / 1000} seconds.`
        : `Could not reach GoAlert at ${new URL(url).origin}: ${extractErrorMessage(error, "unknown error")}`,
    });
  }
}

/**
 * Sign in with a username and password (GoAlert's "basic" identity provider)
 * and return the session token, which GoAlert also accepts as a bearer token.
 * GoAlert refuses the form post without a same-origin Referer.
 */
async function login({
  baseUrl,
  username,
  password,
  fetchImpl,
}: {
  baseUrl: string;
  username: string;
  password: string;
  fetchImpl: typeof fetch;
}): Promise<string> {
  const response = await send({
    url: `${baseUrl}/api/v2/identity/providers/basic`,
    fetchImpl,
    init: {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        referer: `${baseUrl}/`,
      },
      body: new URLSearchParams({ username, password }).toString(),
    },
  });
  const cookies = response.headers.getSetCookie();
  const session = cookies
    .map((c) => /^goalert_session\.2=([^;]+)/.exec(c)?.[1])
    .find((v): v is string => v !== undefined);
  if (!session) {
    throw new GoAlertError({
      kind: "auth",
      message:
        "GoAlert refused the username or password (or password sign-in is turned off on that instance).",
    });
  }
  return session;
}

/** Plain-data client of one GoAlert instance's read API and its generic alert API. */
export interface GoAlertClient {
  listSchedules(): Promise<Array<{ id: string; name: string }>>;
  listShifts(args: {
    scheduleId: string;
    from: Date;
    to: Date;
    now: Date;
  }): Promise<ProviderShift[]>;
}

/**
 * Pure: the shifts of the window `[from, to)` from what GoAlert computed.
 *
 * GoAlert computes shifts from NOW onward only: a window that starts earlier is
 * clamped to now, and a shift that began before the window start is not
 * returned. So the request starts at `min(from, now)`-clamped-to-now (which
 * catches the shift in progress) and the result is clipped to the window here.
 * Adjacent or overlapping shifts of the same person (GoAlert splits at rule
 * boundaries; several rotations can name one person) merge. Shifts of DIFFERENT
 * people that overlap stay separate: both are on call.
 */
export function shiftsInWindow({
  shifts,
  from,
  to,
}: {
  shifts: ProviderShift[];
  from: Date;
  to: Date;
}): ProviderShift[] {
  const clipped = shifts
    .filter((s) => s.end > from && s.start < to)
    .map((s) => ({
      userRef: s.userRef,
      start: new Date(Math.max(s.start.getTime(), from.getTime())),
      end: new Date(Math.min(s.end.getTime(), to.getTime())),
    }))
    .toSorted(
      (a, b) =>
        a.start.getTime() - b.start.getTime() ||
        a.userRef.externalId.localeCompare(b.userRef.externalId),
    );
  const merged: ProviderShift[] = [];
  for (const shift of clipped) {
    const previous = merged.findLast(
      (m) => m.userRef.externalId === shift.userRef.externalId,
    );
    // Touching OR overlapping shifts of one person are one shift: a schedule
    // with several rotations can list the same person from two of them.
    if (previous && shift.start.getTime() <= previous.end.getTime()) {
      if (shift.end > previous.end) previous.end = shift.end;
    } else {
      merged.push({ ...shift });
    }
  }
  return merged;
}

export function createGoAlertClient({
  config,
  fetchImpl = boundedFetch,
}: {
  config: GoAlertConnectionConfig;
  fetchImpl?: typeof fetch;
}): GoAlertClient {
  const baseUrl = normalizeBaseUrl({ baseUrl: config.baseUrl });

  async function token(): Promise<string> {
    if (config.authMode === "password") {
      return login({
        baseUrl,
        username: config.username ?? "",
        password: config.password ?? "",
        fetchImpl,
      });
    }
    return config.apiKey ?? "";
  }

  /** Runs THE read document with the given switches. */
  async function query({
    variables,
  }: {
    variables: Record<string, unknown>;
  }): Promise<unknown> {
    const bearer = await token();
    const response = await send({
      url: `${baseUrl}/api/graphql`,
      fetchImpl,
      init: {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${bearer}`,
        },
        body: JSON.stringify({ query: GOALERT_READ_QUERY, variables }),
      },
    });
    const text = await response.text();
    if (response.status === 401 || response.status === 403) {
      throw new GoAlertError({
        kind: "auth",
        message: `GoAlert rejected the ${
          config.authMode === "password" ? "session" : "API key"
        } (HTTP ${response.status}).`,
      });
    }
    let body: z.infer<typeof GraphQlResponseSchema>;
    try {
      body = GraphQlResponseSchema.parse(JSON.parse(text));
    } catch {
      // A plain-text error from GoAlert's auth layer (expired or malformed token).
      throw new GoAlertError({
        kind: response.status === 400 ? "auth" : "request",
        message:
          response.status === 400
            ? "GoAlert could not read the API key. Paste the token it showed when the key was created."
            : `GoAlert answered HTTP ${response.status} with an unexpected body.`,
      });
    }
    const failure = body.errors?.[0];
    if (failure) {
      if (failure.extensions?.code === "invalid_query") {
        throw new GoAlertError({
          kind: "query",
          message:
            "The GoAlert API key was created for a different query. Create the key with exactly the query shown in the connection form.",
        });
      }
      throw new GoAlertError({
        kind: "request",
        message: `GoAlert: ${failure.message}`,
      });
    }
    return body.data;
  }

  return {
    listSchedules: async () => {
      const out: Array<{ id: string; name: string }> = [];
      let after: string | null = null;
      const nowIso = new Date().toISOString();
      for (let page = 0; page < MAX_SCHEDULE_PAGES; page += 1) {
        const data = SchedulesDataSchema.parse(
          await query({
            variables: {
              schedules: true,
              shifts: false,
              scheduleId: PLACEHOLDER_ID,
              start: nowIso,
              end: nowIso,
              after,
            },
          }),
        );
        const schedules = data.schedules;
        if (!schedules) break;
        out.push(...schedules.nodes);
        if (!schedules.pageInfo.hasNextPage || !schedules.pageInfo.endCursor)
          break;
        after = schedules.pageInfo.endCursor;
      }
      return out.toSorted((a, b) => a.name.localeCompare(b.name));
    },

    listShifts: async ({ scheduleId, from, to, now }) => {
      if (to <= now) return [];
      // GoAlert answers from now onward; start a little before it so the shift
      // in progress is always included, then clip to the window below.
      const data = ShiftsDataSchema.parse(
        await query({
          variables: {
            schedules: false,
            shifts: true,
            scheduleId,
            start: new Date(now.getTime() - START_LOOKBACK_MS).toISOString(),
            end: to.toISOString(),
            after: null,
          },
        }),
      );
      if (!data.schedule) {
        throw new GoAlertError({
          kind: "request",
          message: "This schedule no longer exists in GoAlert.",
        });
      }
      // For a few seconds after a rotation is created GoAlert answers with
      // zero-length shifts only (at the end of the window): its engine has not
      // computed the rotation yet. A schedule with no coverage answers with no
      // shifts at all, so this is "not ready", never "nobody on call". Failing
      // keeps the answer out of the shared cache, which would otherwise serve
      // "empty" for a minute and route pages to nobody.
      const rawShifts = data.schedule.shifts;
      if (
        rawShifts.length > 0 &&
        rawShifts.every((s) => new Date(s.end) <= new Date(s.start))
      ) {
        throw new GoAlertError({
          kind: "request",
          message:
            "GoAlert has not finished setting up this schedule yet (its rotation was just created). Try again in a few seconds.",
        });
      }
      return shiftsInWindow({
        from,
        to,
        shifts: rawShifts.map((s) => ({
          userRef: {
            externalId: s.user.id,
            name: s.user.name,
            email: s.user.email ?? null,
            checkstackUserId: null,
          },
          start: new Date(s.start),
          // A shift that runs past the window is cut at the requested end, which
          // GoAlert has rounded down to the minute.
          end: s.truncated ? to : new Date(s.end),
        })),
      });
    },
  };
}

/** Max lengths GoAlert's generic API accepts. */
const SUMMARY_MAX = 1024;
const DETAILS_MAX = 6144;

/**
 * Post to GoAlert's generic API with a service's integration key. The key is
 * sent as a bearer token (never in the URL, so it cannot land in a proxy log).
 * The API answers 204 with no body: the alert is identified by its dedup key.
 */
export async function postGenericAlert({
  config,
  integrationKey,
  body,
  fetchImpl = boundedFetch,
}: {
  config: Pick<GoAlertConnectionConfig, "baseUrl">;
  integrationKey: string;
  body: Record<string, string>;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const response = await send({
    url: `${normalizeBaseUrl({ baseUrl: config.baseUrl })}/api/v2/generic/incoming`,
    fetchImpl,
    init: {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${integrationKey}`,
      },
      body: JSON.stringify(body),
    },
  });
  if (response.status === 401 || response.status === 403) {
    throw new GoAlertError({
      kind: "auth",
      message:
        "GoAlert rejected the service's integration key. Use the key of a Generic API integration on the target service.",
    });
  }
  if (response.status !== 204 && response.status !== 200) {
    throw new GoAlertError({
      kind: "request",
      message: `GoAlert's generic API answered HTTP ${response.status}.`,
    });
  }
}

export function alertBody({
  summary,
  details,
  dedupKey,
}: {
  summary: string;
  details: Record<string, string>;
  dedupKey: string;
}): Record<string, string> {
  return {
    summary: summary.slice(0, SUMMARY_MAX),
    details: Object.entries(details)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n")
      .slice(0, DETAILS_MAX),
    dedup: dedupKey,
  };
}
