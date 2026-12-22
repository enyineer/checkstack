import path from "node:path";
import { captureStorybook } from "./capture/storybook-capture.ts";

/**
 * Screenshot every Storybook story (light + dark) and build contact sheets.
 *
 *   SHOTS_SB_URL=http://localhost:6107   a served `storybook-static` (required)
 *   SHOTS_QA_OUT=<root>                  output root (writes <root>/storybook)
 *   SHOTS_SB_ONLY=<regex on story id>    quick reruns
 *
 * Build + serve first: `bun run --filter @checkstack/ui storybook:build`, then
 * serve core/ui/storybook-static with any static server.
 */
const baseUrl = process.env.SHOTS_SB_URL ?? "http://localhost:6107";
const only = process.env.SHOTS_SB_ONLY ? new RegExp(process.env.SHOTS_SB_ONLY) : undefined;
const result = await captureStorybook({ baseUrl, outRoot: path.resolve(process.env.SHOTS_QA_OUT ?? ".screenshots/qa"), only });
if (result.failed > 0) process.exitCode = 1;
