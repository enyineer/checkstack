/**
 * A tiny stand-in for the two upstream services the release shots read from: a
 * Backstage catalog (`GET /api/catalog/entities`) and the GitHub REST API (a
 * repository holding GitOps manifests). Both are served by one local Bun server
 * so the GitOps providers and the Backstage import sync for real, over the real
 * scrapers, without the shots depending on the internet.
 *
 * The server lives as long as the screenshot run; the capturer masks its
 * loopback address in the DOM (see `release-capture.ts`).
 */

export const UPSTREAM_PORT = Number(process.env.SHOTS_UPSTREAM_PORT ?? 3220);
export const UPSTREAM_ORIGIN = `http://127.0.0.1:${UPSTREAM_PORT}`;

/** The GitHub org and repository the fake API serves. */
export const GITHUB_ORG = "acme-platform";
export const GITHUB_REPO = "checkstack-config";

export interface BackstageComponentSpec {
  name: string;
  title: string;
  description: string;
  /** Checkstack system id this component is annotated with, when claimed. */
  systemId?: string;
  owner: string;
  /** Opt the entity into the Checkstack import (checkstack.dev/import). */
  importAsSystem?: boolean;
}

export interface BackstagePersonSpec {
  name: string;
  email: string;
  group: string;
}

export interface UpstreamContent {
  components: readonly BackstageComponentSpec[];
  people: readonly BackstagePersonSpec[];
  groups: readonly { name: string; title: string }[];
  manifests: Readonly<Record<string, string>>;
}

function backstageEntities({ content }: { content: UpstreamContent }): unknown[] {
  const entities: unknown[] = [];
  for (const group of content.groups) {
    entities.push({
      apiVersion: "backstage.io/v1alpha1",
      kind: "Group",
      metadata: { name: group.name, namespace: "default", title: group.title },
      spec: {
        type: "team",
        members: content.people
          .filter((p) => p.group === group.name)
          .map((p) => `user:default/${p.name}`),
      },
      relations: content.people
        .filter((p) => p.group === group.name)
        .map((p) => ({ type: "hasMember", targetRef: `user:default/${p.name}` })),
    });
  }
  for (const person of content.people) {
    entities.push({
      apiVersion: "backstage.io/v1alpha1",
      kind: "User",
      metadata: {
        name: person.name,
        namespace: "default",
        annotations: { "acme.dev/email": person.email },
      },
      spec: { memberOf: [`group:default/${person.group}`] },
    });
  }
  for (const component of content.components) {
    const annotations: Record<string, string> = {
      "backstage.io/managed-by-location": `url:https://github.com/${GITHUB_ORG}/${component.name}/tree/main/catalog-info.yaml`,
    };
    if (component.systemId) {
      annotations["checkstack.dev/system-id"] = component.systemId;
    }
    if (component.importAsSystem) {
      annotations["checkstack.dev/import"] = "true";
    }
    entities.push({
      apiVersion: "backstage.io/v1alpha1",
      kind: "Component",
      metadata: {
        name: component.name,
        namespace: "default",
        title: component.title,
        description: component.description,
        annotations,
      },
      spec: { type: "service", lifecycle: "production", owner: `group:default/${component.owner}` },
    });
  }
  return entities;
}

function json(body: unknown, init?: ResponseInit): Response {
  return Response.json(body, init);
}

export interface Upstream {
  stop(): void;
}

export function startUpstream({ content }: { content: UpstreamContent }): Upstream {
  const fullName = `${GITHUB_ORG}/${GITHUB_REPO}`;
  const server = Bun.serve({
    port: UPSTREAM_PORT,
    hostname: "127.0.0.1",
    fetch(request) {
      const url = new URL(request.url);
      const { pathname } = url;
      if (pathname === "/api/catalog/entities") {
        return json(backstageEntities({ content }));
      }
      if (pathname === `/orgs/${GITHUB_ORG}/repos`) {
        return json([{ full_name: fullName, default_branch: "main" }]);
      }
      if (pathname === `/repos/${fullName}`) {
        return json({ full_name: fullName, default_branch: "main" });
      }
      if (pathname === `/repos/${fullName}/git/trees/main`) {
        return json({
          sha: "6f1c2a9",
          truncated: false,
          tree: Object.keys(content.manifests).map((path) => ({ path, type: "blob" })),
        });
      }
      const prefix = `/repos/${fullName}/contents/`;
      if (pathname.startsWith(prefix)) {
        const file = decodeURIComponent(pathname.slice(prefix.length));
        const body = content.manifests[file];
        if (body === undefined) return json({ message: "Not Found" }, { status: 404 });
        return json({ encoding: "base64", content: Buffer.from(body).toString("base64") });
      }
      return json({ message: "Not Found" }, { status: 404 });
    },
  });
  return { stop: () => void server.stop(true) };
}
