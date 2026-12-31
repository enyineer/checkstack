import type { Env } from "./d1";
import { handleRequest, handleScheduled } from "./handler";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest({ request, env, cache: caches.default });
  },
  scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
    return handleScheduled({ env, now: new Date(controller.scheduledTime) });
  },
};
