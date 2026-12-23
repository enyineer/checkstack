import { Hono } from "hono";
import type { PublicHostMatch } from "@checkstack/backend-api";
import {
  createApiRouteHandler,
  registerApiRoute,
} from "../plugin-manager/api-router";
import { createHostRoutingMiddleware } from "./middleware";

/**
 * TEST SUPPORT: the real host lockdown in front of the real `/api` router, the
 * two parts that decide together what a custom domain answers.
 */
export function createPublicHostTestApp({
  primaryHost,
  resolve,
  api,
}: {
  primaryHost: string;
  resolve: (host: string) => PublicHostMatch | null;
  api: Parameters<typeof createApiRouteHandler>[0];
}): { fetch: (request: Request) => Response | Promise<Response> } {
  const app = new Hono();
  app.use(
    "*",
    createHostRoutingMiddleware({
      primaryHost,
      registry: { resolve: async (host) => resolve(host) },
    }),
  );
  registerApiRoute(app, createApiRouteHandler(api));
  return { fetch: (request) => app.fetch(request) };
}
