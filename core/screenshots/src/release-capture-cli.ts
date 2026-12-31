import { captureRelease } from "./capture/release-capture.ts";

/**
 * Re-take the release shots against an instance held up by
 * `SHOTS_HOLD=1 SHOTS_SET=release bun run screenshots` (the capturer reads the
 * held instance through the same admin login; nothing is re-seeded).
 */
const { captured, failed } = await captureRelease();
console.log(`\nDone: ${captured.length} captured, ${failed.length} failed`);
if (failed.length > 0) console.log(`Failed: ${failed.join(", ")}`);
if (failed.length > 0) process.exitCode = 1;
