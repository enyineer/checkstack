import React from "react";
import { Link, useInRouterContext, useNavigate } from "react-router";
import { Button } from "./Button";

/** React Router counts the app's own history entries in `history.state.idx`. */
function hasPreviousPage(): boolean {
  const state: unknown = globalThis.history?.state;
  return (
    typeof state === "object" &&
    state !== null &&
    "idx" in state &&
    typeof state.idx === "number" &&
    state.idx > 0
  );
}

/** "Go back", drawn only when the app has a page to go back to. */
export function GoBackButton(): React.ReactElement | null {
  const navigate = useNavigate();
  if (!hasPreviousPage()) return null;
  return (
    <Button variant="secondary" onClick={() => void navigate(-1)}>
      Go back
    </Button>
  );
}

/** The two ways out of a page that cannot be shown. Nothing outside a router. */
export function PageWayOut(): React.ReactElement | null {
  const inRouter = useInRouterContext();
  if (!inRouter) return null;
  return (
    <>
      <Button asChild>
        <Link to="/">Go to Home</Link>
      </Button>
      <GoBackButton />
    </>
  );
}
