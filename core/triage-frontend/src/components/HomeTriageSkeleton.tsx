import React from "react";
import { ExtensionSlot, HomeTopSlot } from "@checkstack/frontend-api";
import {
  PageLayout,
  SHELL_STICKY_TOP_CLASS,
  SectionCard,
  Skeleton,
  cn,
} from "@checkstack/ui";

/**
 * The verdict bar's frame: a {@link SectionCard} (opaque, bordered like every
 * Home section) whose title is for assistive technology only, since the bar
 * itself says it. Wherever the document scrolls (below `lg`: phones and tablets) it sticks to the top, just below the shell's pinned top bar.
 * Shared by the real bar and its loading state so the two can never differ in
 * size.
 */
export const VerdictFrame: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <SectionCard
    title="Health"
    hideTitle
    // Pins just below the shell's sticky top bar below `lg`, where the document
    // scrolls. At lg+ `<main>` scrolls under a fixed bar, so nothing pins and
    // the offset is 0.
    className={cn("max-lg:sticky max-lg:z-20", SHELL_STICKY_TOP_CLASS, className)}
  >
    <div className="px-3 py-2">{children}</div>
  </SectionCard>
);

/** The verdict bar while the read is pending: its frame, never zeros. */
export const HomeVerdictBarSkeleton: React.FC = () => (
  <VerdictFrame>
    <div role="status" aria-label="Checking health" aria-busy="true">
      <Skeleton className="h-7 w-72 max-w-full" />
    </div>
  </VerdictFrame>
);

/**
 * The header's facts line ("Your starred systems · Updated 8s ago") while the
 * first answer is pending, one text line tall like the real line, so filling
 * it in never pushes the body down.
 */
export const HomeMetaSkeleton: React.FC = () => (
  <div className="flex h-5 items-center">
    <Skeleton className="h-3.5 w-64 max-w-full" />
  </div>
);

/** The scope switch's frame; neutral until the first answer says which scopes exist. */
export const HomeScopeSkeleton: React.FC = () => (
  <Skeleton className="h-8 w-44" />
);

/** The queue's body while the first answer is pending (verdict + table frame). */
export const HomeQueueBodySkeleton: React.FC = () => (
  <div className="space-y-4">
    <HomeVerdictBarSkeleton />
    <Skeleton className="h-24 w-full" />
  </div>
);

/**
 * Home's whole triage section before its data (and, as the section's
 * `fallback`, before its code) has arrived: the real header, with the
 * scope switch and facts line as frames, the top cards, and the verdict and
 * queue frames. The loaded page renders the SAME frames, so nothing moves when
 * the chunk or the data lands.
 */
export const HomeTriageSkeleton: React.FC = () => (
  <PageLayout
    title="Home"
    meta={<HomeMetaSkeleton />}
    maxWidth="5xl"
  >
    <div className="flex justify-end">
      <HomeScopeSkeleton />
    </div>
    <ExtensionSlot slot={HomeTopSlot} />
    <HomeQueueBodySkeleton />
  </PageLayout>
);
