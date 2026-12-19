import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";

/**
 * How the strategy reaches the API server: a server URL plus the credentials
 * to present. Built either from a kubeconfig (the default) or from the pod's
 * service account (operator opt-in only, see `readInClusterEnabled`).
 */
export interface KubernetesConnection {
  /** `https://host:port`, no trailing slash. */
  server: string;
  /** PEM CA bundle for the server, when it is not publicly trusted. */
  caPem?: string;
  /** Bearer token. */
  token?: string;
  clientCertPem?: string;
  clientKeyPem?: string;
  basicAuth?: { username: string; password: string };
  insecureSkipTlsVerify: boolean;
}

const b64 = z.string().optional();

const kubeconfigSchema = z.object({
  "current-context": z.string().optional(),
  clusters: z
    .array(
      z.object({
        name: z.string(),
        cluster: z.object({
          server: z.string(),
          "certificate-authority-data": b64,
          "insecure-skip-tls-verify": z.boolean().optional(),
        }),
      }),
    )
    .default([]),
  users: z
    .array(
      z.object({
        name: z.string(),
        user: z
          .object({
            token: z.string().optional(),
            "client-certificate-data": b64,
            "client-key-data": b64,
            username: z.string().optional(),
            password: z.string().optional(),
            exec: z.unknown().optional(),
            "auth-provider": z.unknown().optional(),
            tokenFile: z.string().optional(),
            "certificate-authority": z.string().optional(),
          })
          .default({}),
      }),
    )
    .default([]),
  contexts: z
    .array(
      z.object({
        name: z.string(),
        context: z.object({ cluster: z.string(), user: z.string() }),
      }),
    )
    .default([]),
});

/** Drop trailing slashes (a loop: a regex here is quadratic on long runs). */
function stripTrailingSlashes({ value }: { value: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

function decode({ value }: { value: string | undefined }): string | undefined {
  return value ? Buffer.from(value, "base64").toString("utf8") : undefined;
}

/**
 * Parse a kubeconfig into a connection. Supported credentials: bearer token,
 * client certificate, basic auth, all with inline (`-data`) material. Anything
 * that would make Checkstack run a program or read a file named by the
 * kubeconfig (`exec` plugins, `auth-provider`, `tokenFile`, file-based CA and
 * certificates) is refused with a message saying what to do instead.
 */
export function connectionFromKubeconfig({
  yaml,
  context,
}: {
  yaml: string;
  context?: string;
}): KubernetesConnection {
  let raw: unknown;
  try {
    raw = parseYaml(yaml);
  } catch (error) {
    throw new Error(
      `The kubeconfig is not valid YAML: ${extractErrorMessage(error)}`,
    );
  }
  const parsed = kubeconfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("The kubeconfig does not look like a kubeconfig (clusters, users and contexts are missing or malformed)");
  }
  const config = parsed.data;
  const contextName = context?.trim() || config["current-context"];
  const selected = config.contexts.find((entry) => entry.name === contextName);
  if (!selected) {
    throw new Error(
      contextName
        ? `The kubeconfig has no context named "${contextName}"`
        : "The kubeconfig has no current-context; set the Context field",
    );
  }
  const cluster = config.clusters.find(
    (entry) => entry.name === selected.context.cluster,
  )?.cluster;
  const user = config.users.find((entry) => entry.name === selected.context.user)?.user;
  if (!cluster) throw new Error(`The kubeconfig context "${selected.name}" names a cluster that does not exist`);
  if (!user) throw new Error(`The kubeconfig context "${selected.name}" names a user that does not exist`);

  if (user.exec !== undefined || user["auth-provider"] !== undefined) {
    throw new Error(
      "This kubeconfig authenticates through an exec or auth-provider plugin, which Checkstack does not run. Create a service account token (kubectl create token) and use a kubeconfig with a static token.",
    );
  }
  if (user.tokenFile !== undefined || user["certificate-authority"] !== undefined) {
    throw new Error(
      "This kubeconfig reads credentials from files on disk. Inline them (kubectl config view --raw --flatten) so the secret is self-contained.",
    );
  }
  const token = user.token;
  const clientCertPem = decode({ value: user["client-certificate-data"] });
  const clientKeyPem = decode({ value: user["client-key-data"] });
  const basicAuth =
    user.username !== undefined && user.password !== undefined
      ? { username: user.username, password: user.password }
      : undefined;
  if (!token && !clientCertPem && !basicAuth) {
    throw new Error("The kubeconfig user has no token, client certificate or basic-auth credentials");
  }

  return {
    server: stripTrailingSlashes({ value: cluster.server }),
    caPem: decode({ value: cluster["certificate-authority-data"] }),
    token,
    clientCertPem,
    clientKeyPem,
    basicAuth,
    insecureSkipTlsVerify: cluster["insecure-skip-tls-verify"] === true,
  };
}

// ---------------------------------------------------------------------------
// In-cluster service account
// ---------------------------------------------------------------------------

/**
 * The operator switch. Reading the pod's own service account lets whoever can
 * edit a check act with Checkstack's identity in the cluster, so it is off
 * unless an operator turns it on for the whole instance. This is an
 * environment variable on purpose: check authors cannot set it.
 */
export const IN_CLUSTER_ENV = "CHECKSTACK_KUBERNETES_IN_CLUSTER";

export function readInClusterEnabled({
  env = process.env,
}: {
  env?: Record<string, string | undefined>;
} = {}): boolean {
  const value = env[IN_CLUSTER_ENV]?.trim().toLowerCase();
  return value === "true" || value === "1" || value === "yes";
}

export const SERVICE_ACCOUNT_DIR = "/var/run/secrets/kubernetes.io/serviceaccount";

/**
 * Build the connection from the pod's service account. The token is read per
 * call: Kubernetes rotates projected tokens, so a value cached at startup
 * would expire.
 */
export async function connectionFromServiceAccount({
  env = process.env,
  read = (path: string) => readFile(path, "utf8"),
  dir = SERVICE_ACCOUNT_DIR,
}: {
  env?: Record<string, string | undefined>;
  read?: (path: string) => Promise<string>;
  dir?: string;
} = {}): Promise<KubernetesConnection> {
  const host = env.KUBERNETES_SERVICE_HOST;
  const port = env.KUBERNETES_SERVICE_PORT ?? "443";
  if (!host) {
    throw new Error(
      "Not running inside a Kubernetes pod (KUBERNETES_SERVICE_HOST is not set)",
    );
  }
  let token: string;
  let caPem: string;
  try {
    const tokenText = await read(`${dir}/token`);
    token = tokenText.trim();
    caPem = await read(`${dir}/ca.crt`);
  } catch (error) {
    throw new Error(
      `Could not read the pod's service account credentials: ${extractErrorMessage(error)}`,
    );
  }
  const bracketed = host.includes(":") ? `[${host}]` : host;
  return {
    server: `https://${bracketed}:${port}`,
    caPem,
    token,
    insecureSkipTlsVerify: false,
  };
}
