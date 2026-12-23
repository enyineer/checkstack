import path from "node:path";
import { captureStorybook } from "./capture/storybook-capture.ts";
import { captureStorybookStates } from "./capture/storybook-states.ts";

/**
 * Screenshot every Storybook story (light + dark) and build contact sheets.
 *
 *   SHOTS_SB_URL=http://localhost:6107   a served `storybook-static` (required)
 *   SHOTS_QA_OUT=<root>                  output root (writes <root>/storybook)
 *   SHOTS_SB_ONLY=<regex on story id>    quick reruns
 *   SHOTS_SB_PHASES=stories,states       default both; "states" shoots only what
 *                                        needs an action (open, ran, hover, focus)
 *
 * Build + serve first: `bun run --filter @checkstack/ui storybook:build`, then
 * serve core/ui/storybook-static with any static server.
 */
const baseUrl = process.env.SHOTS_SB_URL ?? "http://localhost:6107";
const only = process.env.SHOTS_SB_ONLY ? new RegExp(process.env.SHOTS_SB_ONLY) : undefined;
const outRoot = path.resolve(process.env.SHOTS_QA_OUT ?? ".screenshots/qa");
const phases = (process.env.SHOTS_SB_PHASES ?? "stories,states").split(",");
let failed = 0;
if (phases.includes("stories")) {
  const stories = await captureStorybook({ baseUrl, outRoot, only });
  failed += stories.failed;
}
if (phases.includes("states")) {
  const states = await captureStorybookStates({ baseUrl, outRoot, only });
  failed += states.failed;
}
if (failed > 0) process.exitCode = 1;
