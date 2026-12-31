import http from "node:http";
import type { AddressInfo } from "node:net";

/** One request the target saw. */
export interface FlowTargetRequest {
  method: string;
  path: string;
  authorization: string | undefined;
  body: string;
}

export interface FlowTarget {
  port: number;
  /** `http://127.0.0.1:<port>` */
  baseUrl: string;
  requests: FlowTargetRequest[];
  stop: () => Promise<void>;
}

function send(response: http.ServerResponse, status: number, json: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(json));
}

/**
 * A small API for the HTTP flow e2e: `POST /login` checks the password and
 * answers `{ token }`, `GET /api/me` answers `{ name }` only for that bearer
 * token (401 otherwise). It runs in the Playwright worker; the backend reaches
 * it over localhost.
 */
export async function startFlowTarget({
  user,
  password,
  token,
}: {
  user: string;
  password: string;
  token: string;
}): Promise<FlowTarget> {
  const requests: FlowTargetRequest[] = [];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const authorization = request.headers.authorization;
      requests.push({
        method: request.method ?? "GET",
        path: request.url ?? "/",
        authorization,
        body,
      });
      if (request.method === "POST" && request.url === "/login") {
        try {
          const parsed = JSON.parse(body) as { user?: string; password?: string };
          if (parsed.user === user && parsed.password === password) {
            send(response, 200, { token });
            return;
          }
        } catch {
          // fall through to the refusal
        }
        send(response, 401, { error: "bad credentials" });
        return;
      }
      if (request.method === "GET" && request.url === "/api/me") {
        if (authorization === `Bearer ${token}`) send(response, 200, { name: user });
        else send(response, 401, { error: "unauthorized" });
        return;
      }
      send(response, 404, { error: "not found" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
