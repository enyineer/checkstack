import { Mail, ExternalLink } from "lucide-react";
import { AppMark, GithubIcon as Github } from "@checkstack/ui";

/**
 * The page's masthead: a flat Porcelain panel (border, opaque surface, no
 * shadow, gradient or blur) with the Checkstack mark. No href targets or link text
 * change.
 */
export function AboutHero() {
  return (
    <div className="relative rounded-lg border border-border bg-card p-[var(--d-pad)]">
      <div>
        <div className="flex items-start gap-4">
          <AppMark size={40} className="shrink-0" />
          <div className="min-w-0 space-y-1">
            {/* ui-kit-allow: raw-subheading the app name is the hero title, not a section sub-heading */}
            <h3 className="text-2xl font-bold leading-tight text-foreground">
              Checkstack
            </h3>
            <p className="text-sm text-muted-foreground">
              The Modern Status Page &amp; Monitoring Platform
            </p>
          </div>
        </div>

        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Monitor your systems, keep users informed, and maintain trust.
          Checkstack combines the power of a status page, uptime monitoring, and
          incident management into a single, extensible platform.
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href="https://github.com/enyineer/checkstack"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-2 rounded-md border border-border-strong bg-card px-3 text-sm font-medium text-foreground hover:bg-hover"
          >
            <Github className="size-4" />
            GitHub repository
            <ExternalLink className="size-3 text-muted-foreground" />
          </a>
          <a
            href="mailto:hi@enking.dev"
            className="inline-flex h-8 items-center gap-2 rounded-md border border-border-strong bg-card px-3 text-sm font-medium text-foreground hover:bg-hover"
          >
            <Mail className="size-4" />
            hi@enking.dev
          </a>
        </div>
      </div>
    </div>
  );
}
