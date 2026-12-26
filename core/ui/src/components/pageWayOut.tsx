import React from "react";
import { Link, useInRouterContext, useNavigate } from "react-router";
import type { Gate } from "@checkstack/common";
import {
  accessApiRef,
  useOptionalApi,
  usePageContext,
  type AccessApi,
  type ParentPage,
} from "@checkstack/frontend-api";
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
function GoBackButton(): React.ReactElement | null {
  const navigate = useNavigate();
  if (!hasPreviousPage()) return null;
  return (
    <Button variant="secondary" onClick={() => void navigate(-1)}>
      Go back
    </Button>
  );
}

function BackTo({ parent }: { parent: ParentPage }): React.ReactElement {
  return (
    <>
      <Button asChild>
        <Link to={parent.to}>Back to {parent.label}</Link>
      </Button>
      <Button asChild variant="secondary">
        <Link to="/">Go to Home</Link>
      </Button>
    </>
  );
}

/** Leads to the page above only when the person may open that one. */
function GatedBackTo({
  parent,
  gate,
  accessApi,
}: {
  parent: ParentPage;
  gate: Gate;
  accessApi: AccessApi;
}): React.ReactElement {
  const { allowed } = accessApi.useGateAccess(gate);
  return allowed ? <BackTo parent={parent} /> : <PageWayOut />;
}

/**
 * The ways out of a closed page: back to the page above it (the breadcrumbs
 * are gone there), and Home. A page at the top has only the general ways out.
 */
export function ClosedPageWayOut(): React.ReactElement | null {
  const inRouter = useInRouterContext();
  const { parentPage } = usePageContext();
  const accessApi = useOptionalApi(accessApiRef);
  if (!inRouter) return null;
  if (parentPage === undefined || parentPage.to === "/") return <PageWayOut />;
  const { gate } = parentPage;
  if (gate === undefined) return <BackTo parent={parentPage} />;
  return accessApi === undefined ? (
    <PageWayOut />
  ) : (
    <GatedBackTo parent={parentPage} gate={gate} accessApi={accessApi} />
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
