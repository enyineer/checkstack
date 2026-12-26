import React from "react";
import { Link } from "react-router";
import {
  ExtensionComponent,
  IaLandingStatSlot,
  useSlotExtensions,
  useText,
} from "@checkstack/frontend-api";
import { IA_SETTINGS, type IaNodeId } from "@checkstack/common";
import { IA_LEVEL1, IA_SETTINGS_SECTIONS } from "@checkstack/common/host";
import { DynamicIcon, EmptyState, PageLayout, cn, focusRing } from "@checkstack/ui";
import { useVisibleNavRoutes, type NavRoute } from "../components/Sidebar";
import { landingCards, type LandingSection } from "./landing.logic";

function CardStat({ routeId }: { routeId: string }): React.ReactElement | null {
  const stats = useSlotExtensions(IaLandingStatSlot).filter((extension) =>
    extension.metadata?.routeIds.includes(routeId),
  );
  if (stats.length === 0) return null;
  return (
    <div className="mt-3 text-sm text-muted-foreground numeric">
      {stats.map((extension) => (
        <ExtensionComponent
          key={extension.id}
          extension={extension}
          context={{ routeId }}
        />
      ))}
    </div>
  );
}

function LandingCard({ route }: { route: NavRoute }): React.ReactElement {
  const t = useText();
  return (
    <Link
      to={route.path}
      className={cn(
        "block rounded-lg border border-border bg-card p-4 hover:border-link",
        focusRing,
      )}
    >
      <div className="flex items-center gap-2">
        <DynamicIcon
          name={route.nav.icon}
          className="h-4 w-4 text-muted-foreground"
        />
        <span className="font-bold text-foreground">{t(route.nav.label)}</span>
      </div>
      {route.nav.description && (
        <p className="mt-1 text-sm text-muted-foreground">
          {t(route.nav.description)}
        </p>
      )}
      <CardStat routeId={route.id} />
    </Link>
  );
}

function Section({
  section,
}: {
  section: LandingSection<NavRoute>;
}): React.ReactElement {
  return (
    <section className="space-y-3">
      {section.label && (
        <h2 className="text-sm font-bold text-muted-foreground">
          {section.label}
        </h2>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {section.routes.map((route) => (
          <LandingCard key={route.id} route={route} />
        ))}
      </div>
    </section>
  );
}

/**
 * A shell landing page for an IA node without its own page (`/monitors`,
 * `/explore`, `/settings`): one card per child page the user can see, with
 * a count where a plugin contributes a cheap one (IaLandingStatSlot).
 */
export function LandingPage({ node }: { node: IaNodeId }): React.ReactElement {
  const t = useText();
  const visibleRoutes = useVisibleNavRoutes();
  const level1 =
    node === IA_SETTINGS.id
      ? IA_SETTINGS
      : IA_LEVEL1.find((candidate) => candidate.id === node);
  const title = t(level1?.label ?? node);
  const subtitle = level1?.description;
  const sections = landingCards({
    node,
    routes: visibleRoutes,
    settingsSections: IA_SETTINGS_SECTIONS,
  });

  // The shared page header, so the title sits at the same height as on every
  // other page (and the browser tab is named) instead of jumping on arrival.
  return (
    <PageLayout title={title} {...(subtitle ? { subtitle } : {})}>
      {sections.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          description="You do not have access to any page in this area."
        />
      ) : (
        sections.map((section) => (
          <Section key={section.id} section={section} />
        ))
      )}
    </PageLayout>
  );
}
