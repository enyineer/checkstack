import { cn, standaloneLinkClass } from "@checkstack/ui";
import React from "react";
import { Link } from "react-router";
import type { SecretReference } from "@checkstack/secrets-common";
import { isInternalHref } from "./secrets.logic";

/**
 * The name of a referencing object. Links to its page with SPA navigation
 * when the href is an in-app path, as a normal anchor when it is external,
 * and as plain text when the object has no page.
 */
export function ReferenceLink({
  reference,
  className = cn(standaloneLinkClass, "truncate"),
}: {
  reference: Pick<SecretReference, "href" | "objectName">;
  className?: string;
}): React.ReactElement {
  const { href, objectName } = reference;
  if (!href) return <span className="truncate">{objectName}</span>;
  if (isInternalHref({ href })) {
    return (
      <Link className={className} to={href}>
        {objectName}
      </Link>
    );
  }
  return (
    <a className={className} href={href} rel="noreferrer">
      {objectName}
    </a>
  );
}
