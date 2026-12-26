import { TEST_CONFIG } from "./twilio-client";

export interface StubRequest {
  method: string;
  path: string;
  authorization: string | null;
  form: URLSearchParams;
}

/**
 * A local stand-in for Twilio's REST API: it accepts `POST Calls.json` and
 * `GET Accounts/<sid>.json`, records what it was sent and answers like Twilio
 * (a Call SID, or a JSON error). `onCall` lets a test play Twilio afterwards.
 */
export function startTwilioStub({
  onCall,
  failWith: initialFailure,
}: {
  onCall?: (args: { form: URLSearchParams; sid: string }) => void;
  failWith?: { status: number; code: number; message: string };
} = {}) {
  const requests: StubRequest[] = [];
  let failWith = initialFailure;
  let counter = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const form = new URLSearchParams(
        req.method === "POST" ? await req.text() : "",
      );
      requests.push({
        method: req.method,
        path: url.pathname,
        authorization: req.headers.get("authorization"),
        form,
      });
      if (failWith) return Response.json(failWith, { status: failWith.status });
      if (req.method === "POST" && url.pathname.endsWith("/Calls.json")) {
        counter += 1;
        const sid = `CA${String(counter).padStart(32, "0")}`;
        onCall?.({ form, sid });
        return Response.json({ sid, status: "queued" }, { status: 201 });
      }
      if (
        req.method === "GET" &&
        url.pathname === `/2010-04-01/Accounts/${TEST_CONFIG.accountSid}.json`
      ) {
        return Response.json({
          friendly_name: "Test account",
          status: "active",
        });
      }
      return Response.json(
        { code: 20_404, message: "not found", status: 404 },
        { status: 404 },
      );
    },
  });
  return {
    url: `http://localhost:${server.port}`,
    requests,
    /** Make every following request fail like Twilio (or `undefined` to recover). */
    refuse: (failure: typeof initialFailure) => {
      failWith = failure;
    },
    stop: () => server.stop(true),
  };
}
