import { reportQa } from "./capture/qa-capture.ts";

/** Rebuild COVERAGE.md, ISSUES.json and MANIFEST.md from the records of every phase. */
const { missingRoutes } = await reportQa();
if (missingRoutes > 0) process.exitCode = 1;
