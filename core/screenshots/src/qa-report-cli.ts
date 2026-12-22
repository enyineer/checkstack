import { reportQa } from "./capture/qa-capture.ts";

/** Rebuild COVERAGE.md, ISSUES.json and MANIFEST.md from the records of every phase. */
const { missingRoutes, missingDialogs } = await reportQa();
if (missingRoutes + missingDialogs > 0) process.exitCode = 1;
