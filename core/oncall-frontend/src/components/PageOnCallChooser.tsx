import React, { useCallback, useEffect, useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { PageOnCallButton } from "./PageOnCallButton";

/** Whether somebody can be alerted for one system, and how it is called. */
interface Target {
  offered: boolean;
  name: string | undefined;
}

/**
 * Renders nothing: reports whether a system can be offered. A failed read
 * still offers it, so the button can say why it cannot be used.
 */
const TargetProbe: React.FC<{
  systemId: string;
  onTarget: (systemId: string, target: Target) => void;
}> = ({ systemId, onTarget }) => {
  const client = usePluginClient(OncallApi);
  const catalogClient = usePluginClient(CatalogApi);
  const onCall = client.whoIsOnCallForSystem.useGatedQuery({ systemId });
  const mayAlert = client.pageSystem.useGatedMutation({
    gateInput: { systemId },
  });
  const name = readyData(
    catalogClient.getSystem.useGatedQuery({ systemId }),
  )?.name;
  const answered = onCall.state === "ready" || onCall.state === "error";
  const offered =
    answered &&
    !mayAlert.accessLoading &&
    mayAlert.allowed &&
    readyData(onCall)?.attached !== false;
  useEffect(() => {
    onTarget(systemId, { offered, name });
  }, [systemId, offered, name, onTarget]);
  return null;
};

/**
 * "Alert the people on call" for something that affects several systems: every
 * system with a schedule or policy can be picked.
 */
export const PageOnCallChooser: React.FC<{
  systemIds: string[];
  incidentId: string;
  message: string;
}> = ({ systemIds, incidentId, message }) => {
  const [targets, setTargets] = useState<ReadonlyMap<string, Target>>(
    new Map(),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const onTarget = useCallback((systemId: string, target: Target) => {
    setTargets((current) => new Map(current).set(systemId, target));
  }, []);
  const offered = systemIds.filter((id) => targets.get(id)?.offered);
  const systemId = picked && offered.includes(picked) ? picked : offered[0];
  const nameOf = (id: string) => targets.get(id)?.name ?? "Unknown system";

  return (
    <>
      {systemIds.map((id) => (
        <TargetProbe key={id} systemId={id} onTarget={onTarget} />
      ))}
      {systemId && (
        <div className="space-y-1">
          {offered.length > 1 && (
            <Select value={systemId} onValueChange={setPicked}>
              <SelectTrigger aria-label="System to alert the people on call for">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {offered.map((id) => (
                  <SelectItem key={id} value={id}>
                    {nameOf(id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <PageOnCallButton
            key={systemId}
            systemId={systemId}
            systemName={targets.get(systemId)?.name}
            incidentId={incidentId}
            message={message}
          />
        </div>
      )}
    </>
  );
};
