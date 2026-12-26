import React from "react";
import { useParams } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { statusPublicRoutes } from "@checkstack/status-page-common";
import { buildInAppDetailHref } from "../public-kit/public-detail-href";
import { PublicEventDetailHost } from "./PublicEventDetailHost";

/**
 * In-app route wrapper for a public detail page: reads slug, kind and id from
 * the URL and hands them to the generic host. Which kinds have a page is the
 * contributing plugins' business, not this route's.
 */
export const PublicEventDetailPage: React.FC = () => {
  const { slug = "", kind = "", id = "" } = useParams();
  return (
    <PublicEventDetailHost
      slug={slug}
      kind={kind}
      id={id}
      backHref={resolveRoute(statusPublicRoutes.routes.page, { slug })}
      buildDetailHref={buildInAppDetailHref({ slug })}
    />
  );
};
