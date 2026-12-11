import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  accessApiRef,
  useApi,
  usePluginClient,
  useQueryClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { useResourceNames } from "@checkstack/auth-frontend";
import {
  incidentDraftFromProblem,
  incidentProblemLink,
  incidentRoutes,
} from "@checkstack/incident-common";
import type { ProblemActionsContext } from "@checkstack/problems-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { IncidentApi } from "../api";
import { IncidentEditor, type IncidentEditorPreset } from "./IncidentEditor";

/**
 * "Open incident" and "Link to incident" in the problem page header. Opening
 * pre-fills a system-level draft (title, severity, systems) and links the
 * problem; the problem itself is named only in an internal update.
 */
export function ProblemIncidentActions({ problem }: ProblemActionsContext) {
  const accessApi = useApi(accessApiRef);
  const canCreate = accessApi.useProcedureAccess(IncidentApi.contract.createIncident).allowed;
  const canLink = accessApi.useProcedureAccess(IncidentApi.contract.linkProblems).allowed;
  const [editorOpen, setEditorOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const linkedIncidentIds = useMemo(
    () =>
      new Set(
        problem.links
          .filter((link) => link.linkTypeId === incidentProblemLink.linkTypeId)
          .map((link) => link.objectId),
      ),
    [problem.links],
  );

  return (
    <>
      {canLink && (
        <Button variant="secondary" size="sm" onClick={() => setLinkOpen(true)}>
          Link to incident
        </Button>
      )}
      {canCreate && (
        <Button size="sm" onClick={() => setEditorOpen(true)}>
          Open incident
        </Button>
      )}
      {canCreate && editorOpen && (
        <OpenIncidentDialog problem={problem} open={editorOpen} onOpenChange={setEditorOpen} />
      )}
      {canLink && linkOpen && (
        <LinkIncidentDialog
          problemId={problem.id}
          linkedIncidentIds={linkedIncidentIds}
          open={linkOpen}
          onOpenChange={setLinkOpen}
        />
      )}
    </>
  );
}

function OpenIncidentDialog({
  problem,
  open,
  onOpenChange,
}: ProblemActionsContext & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  // Name the problem's system for the draft title, caller-scoped (no load-all).
  const systemIds = useMemo(
    () => (problem.systemId ? [problem.systemId] : []),
    [problem.systemId],
  );
  const { names } = useResourceNames({
    resourceType: catalogResourceTypes.system,
    ids: systemIds,
  });
  const systemName = problem.systemId ? names.get(problem.systemId) : undefined;
  const preset = useMemo<IncidentEditorPreset>(
    () => ({
      ...incidentDraftFromProblem({ problem, systemName }),
      fromProblemIds: [problem.id],
    }),
    [problem, systemName],
  );
  return (
    <IncidentEditor
      open={open}
      onOpenChange={onOpenChange}
      preset={preset}
      onSave={() => onOpenChange(false)}
      onCreated={(incident) =>
        navigate(resolveRoute(incidentRoutes.routes.detail, { incidentId: incident.id }))
      }
    />
  );
}

function LinkIncidentDialog({
  problemId,
  linkedIncidentIds,
  open,
  onOpenChange,
}: {
  problemId: string;
  linkedIncidentIds: Set<string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = usePluginClient(IncidentApi);
  const queryClient = useQueryClient();
  const [incidentId, setIncidentId] = useState("");
  // Open incidents the caller can read; already linked ones are not offered.
  const { data, isLoading } = client.listIncidents.useQuery({ limit: 100 });
  const candidates = (data?.items ?? []).filter((incident) => !linkedIncidentIds.has(incident.id));
  const link = client.linkProblems.useGatedMutation({
    gateInput: { incidentId },
    toast: { ok: "Problem linked to the incident", fail: "Failed to link the problem" },
    onSuccess: () => {
      // The problem page shows its links: refresh the problems plugin too.
      void queryClient.invalidateQueries({ queryKey: [["problems"]] });
      onOpenChange(false);
    },
  });
  const chosen = incidentId.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link to incident</DialogTitle>
          <DialogDescription>
            The problem appears on the incident with its recoveries and
            relapses as internal updates. Nothing is published.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 py-2">
          <Label htmlFor="link-incident">Open incident</Label>
          <Select value={incidentId} onValueChange={setIncidentId} disabled={isLoading}>
            <SelectTrigger id="link-incident">
              <SelectValue
                placeholder={
                  isLoading
                    ? "Loading incidents..."
                    : candidates.length === 0
                      ? "No open incidents to link"
                      : "Choose an incident"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {candidates.map((incident) => (
                <SelectItem key={incident.id} value={incident.id}>
                  {incident.reference} {incident.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {chosen && !link.accessLoading && !link.allowed && (
            <p className="text-sm text-destructive">
              You cannot change this incident. Choose another one.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!chosen || !link.allowed || link.isPending}
            onClick={() => link.mutate({ incidentId, problemIds: [problemId] })}
          >
            Link
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
