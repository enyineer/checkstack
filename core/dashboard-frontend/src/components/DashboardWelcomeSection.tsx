import React from "react";
import { Link, useNavigate } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { authRoutes } from "@checkstack/auth-common";
import { Button, EmptyState } from "@checkstack/ui";
import { catalogConfigureHref, catalogContract } from "@checkstack/catalog-common";
import { TipBanner } from "@checkstack/tips-frontend";
import { useAccessRules } from "@checkstack/auth-frontend";
import { pluginMetadata as dashboardTipMetadata } from "../pluginMetadata";
import { QueueLagAlert } from "@checkstack/queue-frontend";
import { showGuestSignInCard } from "./guest-home.logic";
import { Lightbulb, LogIn } from "lucide-react";

/**
 * Dashboard section: welcome banner and queue-lag alert. The first-run
 * "getting started" guidance lives in the welcome tour (the "First steps"
 * chapter), not here.
 *
 * Registered as a DashboardSlot extension with priority 0 so it renders first.
 */
export const DashboardWelcomeSection: React.FC = () => {
  const navigate = useNavigate();
  // The welcome tip talks to someone setting Checkstack up ("add a system in
  // the Catalog"); an anonymous visitor cannot act on it.
  const {
    isAuthenticated,
    accessRules,
    loading: sessionLoading,
  } = useAccessRules();

  return (
    <>
      <QueueLagAlert />

      {/*
        Guests see only what an admin granted to the Anonymous role (nothing by
        default), so Home would otherwise be an empty page with no way forward.
        A guest who may View issues gets the triage Home view instead.
      */}
      {showGuestSignInCard({
        sessionLoading,
        accessLoading: false,
        isAuthenticated,
        grantedRules: accessRules,
      }) && (
        <EmptyState
          className="rounded-lg border border-border bg-card"
          icon={<LogIn className="size-5" aria-hidden="true" />}
          title="Sign in to see your systems"
          description="You are viewing Checkstack as a guest. Sign in to see the systems, health and incidents your team monitors."
          actions={
            <Button asChild>
              <Link to={resolveRoute(authRoutes.routes.login)}>Sign in</Link>
            </Button>
          }
        />
      )}

      {isAuthenticated && (
      <TipBanner
        plugin={dashboardTipMetadata}
        id="welcome"
        // The tip suggests adding a system: show that to people who may
        // create one (global rule OR a team creator/parent grant), and a
        // read-only wording to everyone else.
        gate={{ procedure: catalogContract.createSystem }}
        readOnly={{
          description: (
            <>
              This is your dashboard. It surfaces only the systems that need
              attention right now - everything healthy stays out of your way.
            </>
          ),
        }}
        title="Welcome to Checkstack"
        description={
          <>
            This is your dashboard. It surfaces only the systems that need
            attention right now - everything healthy stays out of your way. To
            bring it to life, add a system in the <strong>Catalog</strong>,
            then attach a health check to it.
          </>
        }
        action={{
          label: "Open systems",
          onClick: () => navigate(catalogConfigureHref({ create: false })),
        }}
        actionHint={
          <span className="inline-flex items-center gap-1.5">
            <Lightbulb
              className="size-3.5 shrink-0 text-warning"
              aria-hidden="true"
            />
            See a small lightbulb next to a button or control? Click it for a
            short explanation of what that feature does.
          </span>
        }
      />
      )}

    </>
  );
};
