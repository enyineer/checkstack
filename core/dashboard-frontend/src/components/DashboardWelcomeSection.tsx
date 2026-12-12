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
 * The "Welcome" dashboard widget: the welcome tip only. The queue-lag alert
 * and the guest sign-in card belong to the top of Home ({@link HomeTopNotices}),
 * which always renders on Home; repeating them here showed them twice whenever
 * this widget renders on Home too (a guest's fallback Home, or a pinned
 * dashboard holding it). The first-run guidance lives in the welcome tour.
 *
 * Registered as a DashboardSlot extension with priority 0 so it renders first.
 */
export const DashboardWelcomeSection: React.FC = () => (
  <HomeNotices placement="welcome-widget" />
);

/**
 * The top of Home: the queue-lag alert and, for a guest who cannot see the
 * triage list, the sign-in card. The welcome tip is left out there because
 * the welcome tour card on Home already greets new users.
 */
export const HomeTopNotices: React.FC = () => <HomeNotices placement="home-top" />;

/**
 * Which notices each placement renders. Every notice has exactly one owner, so
 * no notice appears twice when both placements render on one page.
 */
export const HOME_NOTICE_OWNERS = {
  queueLag: "home-top",
  guestSignIn: "home-top",
  welcomeTip: "welcome-widget",
} as const satisfies Record<string, HomeNoticePlacement>;

type HomeNoticePlacement = "home-top" | "welcome-widget";

const HomeNotices: React.FC<{ placement: HomeNoticePlacement }> = ({
  placement,
}) => {
  const owns = (notice: keyof typeof HOME_NOTICE_OWNERS): boolean =>
    HOME_NOTICE_OWNERS[notice] === placement;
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
      {owns("queueLag") && <QueueLagAlert />}

      {/*
        Guests see only what an admin granted to the Anonymous role (nothing by
        default), so Home would otherwise be an empty page with no way forward.
        A guest who may View problems sees the triage list instead.
      */}
      {owns("guestSignIn") &&
        showGuestSignInCard({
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

      {isAuthenticated && owns("welcomeTip") && (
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
              This is Home. It lists only the systems that need attention
              right now - everything healthy stays out of your way.
            </>
          ),
        }}
        title="Welcome to Checkstack"
        description={
          <>
            This is Home. It lists only the systems that need attention right
            now - everything healthy stays out of your way. To bring it to
            life, add a system in the <strong>Catalog</strong>,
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
