/**
 * Per-browser-session tour memory (never a source of truth: the baseline itself
 * lives in Postgres).
 */
const BASELINE_SESSION_KEY = "checkstack.tour.baselineThisSession";

/** Remember that the welcome card was answered in this browser session. */
export function markBaselineTakenThisSession(): void {
  try {
    globalThis.sessionStorage.setItem(BASELINE_SESSION_KEY, "1");
  } catch {
    // Storage blocked: the prompt may show in this session; harmless.
  }
}

/**
 * Whether the person answered the welcome card in this browser session. The
 * "New for you" prompt stays quiet for the rest of such a session: on a first
 * sign-in everything is new, so a "New" badge right after the welcome card
 * means nothing.
 */
export function baselineTakenThisSession(): boolean {
  try {
    return globalThis.sessionStorage.getItem(BASELINE_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}
