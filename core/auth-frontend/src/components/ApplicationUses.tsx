import type { ApplicationDeleteFacts } from "./applicationUsage.logic";

/** The names of what runs as an application, in the question before it is deleted. */
export const ApplicationUses = ({
  shown,
  more,
}: Pick<ApplicationDeleteFacts, "shown" | "more">) => (
  <div className="space-y-2">
    {shown.length > 0 && (
      <ul aria-label="What runs as this application" className="space-y-1">
        {shown.map((use, index) => (
          <li key={`${use.kindLabel}:${use.name}:${index}`} className="[overflow-wrap:anywhere]">
            <span className="font-medium text-foreground">{use.name}</span>{" "}
            <span className="text-muted-foreground">({use.kindLabel})</span>
          </li>
        ))}
      </ul>
    )}
    {more && <p>{more}</p>}
  </div>
);
