import React from "react";
import { X } from "lucide-react";
import { extractErrorMessage } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { oncallAccess, type ExternalPerson } from "@checkstack/oncall-common";
import {
  Badge,
  Button,
  FormError,
  QueryBoundary,
  LoadingSpinner,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { useScheduleProviders } from "../hooks";
import { describeMatch, providerLabel } from "../external-source.logic";
import { UserPicker } from "./UserPicker";

/**
 * The people an external schedule puts on call in the next 30 days and who each
 * one resolves to. A person matches a Checkstack user by verified email; the
 * ones that do not match are listed first so an admin can map them by hand.
 * Unmapped people show on the timeline but cannot be paged.
 */
export const ExternalPeopleSection: React.FC<{
  scheduleId: string;
  providerId: string;
}> = ({ scheduleId, providerId }) => {
  const client = usePluginClient(OncallApi);
  const accessApi = useApi(accessApiRef);
  // A mapping is shared by every schedule on the connection, so only the
  // global manage rule edits it (the backend enforces the same).
  const { allowed: canMap } = accessApi.useAccess(oncallAccess.schedule.manage);
  const providers = useScheduleProviders();
  const label = providerLabel({ providerId, providers });

  const read = client.listExternalPeople.useGatedQuery({ scheduleId });
  const people = readyData(read) ?? [];
  const unmapped = people.filter((p) => p.userId === null).length;

  const mapMutation = client.setExternalUserMapping.useGatedMutation({
    toast: { ok: "Mapping saved", fail: "Failed to save the mapping" },
  });
  const map = ({
    person,
    userId,
  }: {
    person: ExternalPerson;
    userId: string | null;
  }) =>
    mapMutation.mutate({
      scheduleId,
      externalId: person.externalId,
      userId,
      externalName: person.name,
    });

  return (
    <div className="space-y-3">
      <QueryBoundary
        query={read}
        resource={`the people on the ${label} schedule`}
        loading={
          <div className="flex justify-center p-4">
            <LoadingSpinner />
          </div>
        }
      >
        {() =>
          people.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nobody is on call on this schedule in the next 30 days.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {unmapped === 0
                  ? `Everyone on the ${label} schedule matches a Checkstack user.`
                  : `${unmapped} of ${people.length} ${people.length === 1 ? "person has" : "people have"} no Checkstack user yet and cannot be paged.`}
              </p>
              <ul className="divide-y divide-border rounded-md border border-border bg-card">
                {people.map((person) => (
                  <li
                    key={person.externalId}
                    className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {person.name ?? person.externalId}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {person.email ?? "No email in " + label}
                      </div>
                    </div>
                    <Badge variant={person.userId ? "outline" : "destructive"}>
                      {describeMatch({
                        source: person.source,
                        userName: person.userName,
                      })}
                    </Badge>
                    {canMap && (
                      <div className="flex items-center gap-1">
                        <div className="w-56">
                          <UserPicker
                            aria-label={`Map ${person.name ?? person.externalId} to a Checkstack user`}
                            value={
                              person.source === "manual"
                                ? (person.userId ?? undefined)
                                : undefined
                            }
                            knownNames={
                              person.userId
                                ? new Map([[person.userId, person.userName]])
                                : undefined
                            }
                            onChange={(userId) => {
                              if (userId) map({ person, userId });
                            }}
                          />
                        </div>
                        {person.source === "manual" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Clear the mapping of ${person.name ?? person.externalId}`}
                            onClick={() => map({ person, userId: null })}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {!canMap && unmapped > 0 && (
                <p className="text-xs text-muted-foreground">
                  Ask an administrator to map them: a mapping applies to every
                  schedule on the same connection, so it needs the global
                  on-call manage right.
                </p>
              )}
            </>
          )
        }
      </QueryBoundary>
      <FormError>
        {mapMutation.error
          ? extractErrorMessage(
              mapMutation.error,
              "Could not save the mapping.",
            )
          : undefined}
      </FormError>
    </div>
  );
};
