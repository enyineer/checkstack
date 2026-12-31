import React from "react";
import { Link } from "react-router";
import type { EntityRefKind } from "@checkstack/automation-common";
import {
  artifactDataEntries,
  type ArtifactDataEntry,
} from "../pages/artifacts.logic";
import { useEntityLinks } from "../pages/use-entity-links";
import {
  ResultValue,
  Disclosure,
  EmptyHint,
  FactList,
  Panel,
  linkClass,
} from "@checkstack/ui";

/** One field's value, with entity ids shown by name and linked when known. */
const EntryValue: React.FC<{ entry: ArtifactDataEntry }> = ({ entry }) => {
  if (!entry.entity) return <>{entry.value}</>;
  return <EntityIds kind={entry.entity.kind} ids={entry.entity.ids} />;
};

const EntityIds: React.FC<{ kind: EntityRefKind; ids: string[] }> = ({
  kind,
  ids,
}) => {
  const sortedIds = React.useMemo(() => [...new Set(ids)].toSorted(), [ids]);
  const links = useEntityLinks({ kind, ids: sortedIds });
  return (
    <span>
      {ids.map((id, index) => {
        const link = links[id];
        return (
          <React.Fragment key={`${id}-${index}`}>
            {index > 0 && ", "}
            {link ? (
              <Link to={link.href} className={linkClass}>
                {link.label}
              </Link>
            ) : (
              <span className="text-muted-foreground">Name not available</span>
            )}
          </React.Fragment>
        );
      })}
    </span>
  );
};

/**
 * What a step created, readably: a label/value list (labels from the type's
 * schema titles or the field names), plus everything it stored behind a
 * disclosure, for anyone who needs the exact values.
 * Carries its own opaque surface so it reads the same on any page.
 */
export const ArtifactDataView: React.FC<{
  data: Record<string, unknown>;
  schema?: Record<string, unknown>;
}> = ({ data, schema }) => {
  const entries = React.useMemo(
    () => artifactDataEntries({ data, schema }),
    [data, schema],
  );
  return (
    <Panel surface="inset" className="space-y-2">
      {entries.length === 0 ? (
        <EmptyHint>This result has no details.</EmptyHint>
      ) : (
        <FactList
          size="sm"
          labelWidth="9rem"
          facts={entries.map((entry) => ({
            key: entry.path,
            label: entry.label,
            value: <EntryValue entry={entry} />,
          }))}
        />
      )}
      <Disclosure label="All data">
        <ResultValue value={data} label="All data" hideLabel defaultRaw className="mt-2" />
      </Disclosure>
    </Panel>
  );
};
