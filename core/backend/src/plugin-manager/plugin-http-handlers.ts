import { pluginError } from "@checkstack/common/host";

export type PluginHttpHandler = (req: Request) => Promise<Response>;

/**
 * Where a plugin's handler answers. The slash between the plugin and its path
 * is ours to add: "saml/login" once became `/api/auth-samlsaml/login`, which
 * nobody calls.
 */
export function pluginHttpPath({
  pluginId,
  path,
}: {
  pluginId: string;
  path: string;
}): string {
  const own = path.replace(/^\/+/, "");
  return own === "" ? `/api/${pluginId}` : `/api/${pluginId}/${own}`;
}

/**
 * The raw HTTP handlers plugins mount, by full path (`/api/<pluginId>/...` and
 * `/.well-known/...`), with the plugin that owns each path.
 *
 * It stays a `Map` for the dispatchers that walk it. Registration goes through
 * {@link add}: one path has one owner, and {@link removeByOwner} takes a
 * plugin's paths away when it leaves this process.
 */
export class PluginHttpHandlers extends Map<string, PluginHttpHandler> {
  private readonly owners = new Map<string, string>();

  add({
    path,
    handler,
    owner,
  }: {
    path: string;
    handler: PluginHttpHandler;
    owner: string;
  }): void {
    const existing = this.owners.get(path);
    if (existing !== undefined) {
      throw pluginError({
        code: "CSP506",
        message:
          existing === owner
            ? `Plugin '${owner}' registers an HTTP handler for '${path}' twice.`
            : `The HTTP path '${path}' is already served by plugin '${existing}', so plugin '${owner}' cannot serve it too.`,
      });
    }
    this.owners.set(path, owner);
    this.set(path, handler);
  }

  removeByOwner({ owner }: { owner: string }): void {
    for (const [path, pathOwner] of this.owners) {
      if (pathOwner !== owner) continue;
      this.owners.delete(path);
      this.delete(path);
    }
  }
}
