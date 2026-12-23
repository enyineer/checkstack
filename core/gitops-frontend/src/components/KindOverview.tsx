import { Link } from "react-router";
import { cn, linkClass, MarkdownBlock, Subheading, touchTarget } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import {
  GITOPS_OVERVIEW_SECTIONS,
  gitopsRoutes,
} from "@checkstack/gitops-common";
import { YamlBlock } from "./YamlBlock";

/** How GitOps works, in the cross-kind rules written once in gitops-common. */
export function KindOverview() {
  return (
    <div className="space-y-8">
      <nav aria-label="On this page" data-nav-ok="inline anchor links" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {GITOPS_OVERVIEW_SECTIONS.map((section) => (
          <a key={section.id} href={`#gitops-${section.id}`} className={cn("inline-flex items-center", linkClass, touchTarget)}>
            {section.title}
          </a>
        ))}
      </nav>
      {GITOPS_OVERVIEW_SECTIONS.map((section) => (
        <section key={section.id} id={`gitops-${section.id}`} className="space-y-3">
          <Subheading>{section.title}</Subheading>
          <MarkdownBlock>{section.body}</MarkdownBlock>
          {section.sample && (
            <YamlBlock value={section.sample.code} label={`${section.title} sample`} />
          )}
          {section.id === "how-it-works" && (
            <p className="text-sm text-muted-foreground">
              Set up a repository on the{" "}
              <Link
                to={resolveRoute(gitopsRoutes.routes.section, { section: "providers" })}
                className="text-link underline underline-offset-2"
              >
                GitOps providers
              </Link>{" "}
              page, then watch objects and orphans on{" "}
              <Link
                to={resolveRoute(gitopsRoutes.routes.section, { section: "status" })}
                className="text-link underline underline-offset-2"
              >
                Sync status
              </Link>
              .
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
