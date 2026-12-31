import React from "react";
import { Link, useInRouterContext } from "react-router";
import {
  resolveSettingsPath,
  type SettingsPageDescriptor,
} from "@checkstack/common";
import { accessApiRef, useApi, useText } from "@checkstack/frontend-api";
import { cn, focusRing, linkClass } from "../utils";

export interface SettingsLinkProps {
  /** The settings page, from the owning plugin's `*-common` package. */
  page: SettingsPageDescriptor;
  /** One of the page's section ids: the link opens that section. */
  section?: string;
  /** Other words than the page's (or section's) own name. Rarely needed. */
  children?: React.ReactNode;
  className?: string;
}

/**
 * The name of a settings page as a link to it. Use it wherever a text sends
 * somebody to the settings: "Add one in <SettingsLink page={...} />." The name
 * comes from the page itself, so it cannot go stale. A person who may not open
 * the page reads the name without a link.
 */
export function SettingsLink({
  page,
  section,
  children,
  className,
}: SettingsLinkProps): React.ReactElement {
  const t = useText();
  const inRouter = useInRouterContext();
  const target = page.sections.find((candidate) => candidate.id === section);
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useGateAccess(
    target?.gate ?? { any: page.sections.map((candidate) => candidate.gate) },
  );
  const label = children ?? t(target?.label ?? page.label);
  if (!allowed || !inRouter) return <span className={className}>{label}</span>;
  return (
    <Link
      to={resolveSettingsPath({ page, section })}
      className={cn(linkClass, "rounded-sm", focusRing, className)}
    >
      {label}
    </Link>
  );
}
