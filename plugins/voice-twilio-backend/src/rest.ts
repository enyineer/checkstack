import { boundedFetch } from "@checkstack/backend-api";
import { z } from "zod";
import { trimTrailingSlashes, type TwilioConfig } from "./config";

export const TWILIO_API_BASE = "https://api.twilio.com";

const CreatedCallSchema = z.object({ sid: z.string().min(1) });
const TwilioErrorSchema = z.object({
  code: z.number().optional(),
  message: z.string().optional(),
  status: z.number().optional(),
});
const CallListSchema = z.object({
  calls: z.array(
    z.object({ sid: z.string().min(1), date_created: z.string() }),
  ),
});
const AccountSchema = z.object({
  friendly_name: z.string().optional(),
  status: z.string().optional(),
});

/** A failed Twilio REST request. The message never carries a credential. */
export class TwilioApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | undefined,
  ) {
    super(message);
    this.name = "TwilioApiError";
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface CreateCallArgs {
  to: string;
  from: string;
  /** Webhook that returns TwiML when the call is answered. */
  url?: string;
  /** Inline TwiML instead of a webhook (the test call). */
  twiml?: string;
  statusCallback?: string;
  timeoutSeconds: number;
}

function basicAuth({ config }: { config: TwilioConfig }): string {
  const user = config.apiKeySid ?? config.accountSid;
  const password = config.apiKeySecret ?? config.authToken;
  return `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
}

async function failure({
  response,
}: {
  response: Response;
}): Promise<TwilioApiError> {
  const text = await response.text().catch(() => "");
  let parsed: z.infer<typeof TwilioErrorSchema> = {};
  try {
    parsed = TwilioErrorSchema.parse(JSON.parse(text));
  } catch {
    // Not JSON: keep the status only.
  }
  const detail = parsed.message ? `: ${parsed.message}` : "";
  const code =
    parsed.code === undefined ? "" : ` (Twilio error ${parsed.code})`;
  return new TwilioApiError(
    `Twilio answered HTTP ${response.status}${detail}${code}`,
    response.status,
    parsed.code,
  );
}

/**
 * The two Twilio REST calls the provider needs: create a call, and read the
 * account (a credentials check). `fetchImpl` and `apiBase` exist so tests can
 * point it at a local stub; production uses the real API.
 */
export function createTwilioRestClient({
  fetchImpl = boundedFetch,
  apiBase = TWILIO_API_BASE,
}: { fetchImpl?: FetchLike; apiBase?: string } = {}) {
  const accountUrl = ({ config }: { config: TwilioConfig }) =>
    `${trimTrailingSlashes({ value: apiBase })}/2010-04-01/Accounts/${config.accountSid}`;

  return {
    async createCall({
      config,
      args,
    }: {
      config: TwilioConfig;
      args: CreateCallArgs;
    }): Promise<{ sid: string }> {
      const body = new URLSearchParams({
        To: args.to,
        From: args.from,
        Timeout: String(args.timeoutSeconds),
      });
      if (args.url) {
        body.set("Url", args.url);
        body.set("Method", "POST");
      }
      if (args.twiml) body.set("Twiml", args.twiml);
      if (args.statusCallback) {
        body.set("StatusCallback", args.statusCallback);
        body.set("StatusCallbackMethod", "POST");
        for (const event of ["initiated", "ringing", "answered", "completed"]) {
          body.append("StatusCallbackEvent", event);
        }
      }
      const response = await fetchImpl(`${accountUrl({ config })}/Calls.json`, {
        method: "POST",
        headers: {
          authorization: basicAuth({ config }),
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      if (!response.ok) throw await failure({ response });
      return CreatedCallSchema.parse(await response.json());
    },

    /** The calls Twilio has from one number to another, newest first. */
    async listCalls({
      config,
      to,
      from,
    }: {
      config: TwilioConfig;
      to: string;
      from: string;
    }): Promise<Array<{ sid: string; createdAt: Date }>> {
      const query = new URLSearchParams({ To: to, From: from, PageSize: "20" });
      const response = await fetchImpl(
        `${accountUrl({ config })}/Calls.json?${query}`,
        {
          method: "GET",
          headers: {
            authorization: basicAuth({ config }),
            accept: "application/json",
          },
          signal: AbortSignal.timeout(15_000),
          redirect: "error",
        },
      );
      if (!response.ok) throw await failure({ response });
      return CallListSchema.parse(await response.json()).calls.map((call) => ({
        sid: call.sid,
        createdAt: new Date(call.date_created),
      }));
    },

    /** Check the credentials without placing a call. */
    async fetchAccount({
      config,
    }: {
      config: TwilioConfig;
    }): Promise<{ name: string; status: string }> {
      const response = await fetchImpl(`${accountUrl({ config })}.json`, {
        method: "GET",
        headers: {
          authorization: basicAuth({ config }),
          accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      if (!response.ok) throw await failure({ response });
      const account = AccountSchema.parse(await response.json());
      return {
        name: account.friendly_name ?? "",
        status: account.status ?? "unknown",
      };
    },
  };
}

export type TwilioRestClient = ReturnType<typeof createTwilioRestClient>;
