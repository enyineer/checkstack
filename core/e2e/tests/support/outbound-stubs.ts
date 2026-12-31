import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

/** A self-signed certificate for 127.0.0.1 / localhost, made with the openssl CLI. */
export interface SelfSigned {
  key: string;
  cert: string;
  fingerprint256: string;
}

export function makeSelfSigned({
  commonName,
}: {
  commonName: string;
}): SelfSigned {
  const dir = mkdtempSync(path.join(tmpdir(), "e2e-outbound-"));
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        // Name the curve: LibreSSL (macOS) otherwise writes out its parameters,
        // and a server refuses such a key.
        "-pkeyopt",
        "ec_param_enc:named_curve",
        "-nodes",
        "-keyout",
        path.join(dir, "key.pem"),
        "-out",
        path.join(dir, "cert.pem"),
        "-days",
        "30",
        "-subj",
        `/CN=${commonName}`,
        "-addext",
        "subjectAltName=IP:127.0.0.1,DNS:localhost",
      ],
      { stdio: "ignore" },
    );
    const cert = readFileSync(path.join(dir, "cert.pem"), "utf8");
    return {
      key: readFileSync(path.join(dir, "key.pem"), "utf8"),
      cert,
      fingerprint256: new X509Certificate(cert).fingerprint256,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface SeenRequest {
  method: string;
  path: string;
}

export interface StubServer {
  port: number;
  requests: SeenRequest[];
  stop: () => Promise<void>;
}

/** A local HTTP (or HTTPS with `tls`) server that answers 200 and records requests. */
export async function startStubServer({
  tls,
}: {
  tls?: { key: string; cert: string };
} = {}): Promise<StubServer> {
  const requests: SeenRequest[] = [];
  const handler: http.RequestListener = (request, response) => {
    requests.push({
      method: request.method ?? "GET",
      path: request.url ?? "/",
    });
    response.writeHead(200, { "content-type": "text/plain" });
    response.end(request.method === "HEAD" ? undefined : "ok");
  };
  const server = tls
    ? https.createServer(tls, handler)
    : http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
