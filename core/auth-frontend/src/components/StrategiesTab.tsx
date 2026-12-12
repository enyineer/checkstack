import React, { useState } from "react";
import {
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  useToast,
  useEditorForm,
} from "@checkstack/ui";
import { Shield } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { AuthStrategy } from "../api";
import { AuthStrategyCard } from "./AuthStrategyCard";

export interface StrategiesTabProps {
  strategies: AuthStrategy[];
  canManageStrategies: boolean;
  onDataChange: () => Promise<void>;
}

export const StrategiesTab: React.FC<StrategiesTabProps> = ({
  strategies,
  canManageStrategies,
  onDataChange,
}) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();

  // The lockout guard's explanation is too long for a toast; show it inline.
  const [lockoutMessage, setLockoutMessage] = useState<string>();
  const [expandedStrategy, setExpandedStrategy] = useState<string>();

  // Seed the editable per-strategy configs once per set of strategies. Keying
  // on the strategy-id list re-seeds when a strategy is added/removed but
  // ignores background refetches that return the same set, so an in-progress
  // strategy-config edit is not wiped when the strategies query refetches.
  const { form: strategyConfigs, setForm: setStrategyConfigs } = useEditorForm<
    typeof strategies,
    Record<string, Record<string, unknown>>
  >({
    data: strategies,
    key: (list) => list.map((s) => s.id).join(","),
    toForm: (list) => {
      const configs: Record<string, Record<string, unknown>> = {};
      for (const strategy of list) {
        configs[strategy.id] = strategy.config || {};
      }
      return configs;
    },
    initial: {},
  });

  // A change applies at once: every successful update reloads sign-in (the
  // reload is non-disruptive), so there is no separate "Reload sign-in" step
  // an admin could forget.
  const reloadAuthMutation = authClient.reloadAuth.useMutation({
    toast: { fail: "Saved, but sign-in could not be reloaded" },
    onSuccess: () => {
      void onDataChange();
    },
  });

  const updateStrategyMutation = authClient.updateStrategy.useMutation({
    toast: { ok: "Sign-in updated", fail: "Failed to update strategy" },
    onSuccess: () => {
      setLockoutMessage(undefined);
      reloadAuthMutation.mutate({});
    },
    onError: (error) => {
      if ("code" in error && error.code === "PRECONDITION_FAILED") {
        setLockoutMessage(error.message);
      }
    },
  });

  const handleToggleStrategy = async (strategyId: string, enabled: boolean) => {
    await updateStrategyMutation
      .mutateAsync({ id: strategyId, enabled })
      .catch(() => {
        // Reported by the mutation toast (and the lockout alert below).
      });
  };

  const handleSaveStrategyConfig = async (
    strategyId: string,
    config: Record<string, unknown>
  ) => {
    const strategy = strategies.find((s) => s.id === strategyId);
    if (!strategy) {
      toast.error("Strategy not found");
      return;
    }
    setStrategyConfigs({
      ...strategyConfigs,
      [strategyId]: config,
    });
    await updateStrategyMutation.mutateAsync({
      id: strategyId,
      enabled: strategy.enabled,
      config,
    });
  };

  const enabledStrategies = strategies.filter((s) => s.enabled);
  const hasNoEnabled = enabledStrategies.length === 0;

  return (
    <div className="space-y-4">
      {lockoutMessage && (
        <Alert variant="error">
          <AlertIcon>
            <Shield className="h-4 w-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>This would lock everyone out</AlertTitle>
            <AlertDescription>{lockoutMessage}</AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {hasNoEnabled && (
        <Alert variant="warning">
          <AlertIcon>
            <Shield className="h-4 w-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>No authentication strategies enabled</AlertTitle>
            <AlertDescription>
              Nobody can sign in. Turn on at least one sign-in method.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}

      {strategies.map((strategy) => (
        <AuthStrategyCard
          key={strategy.id}
          strategy={strategy}
          onToggle={handleToggleStrategy}
          onSaveConfig={handleSaveStrategyConfig}
          disabled={!canManageStrategies}
          expanded={expandedStrategy === strategy.id}
          onExpandedChange={(isExpanded) => {
            setExpandedStrategy(isExpanded ? strategy.id : undefined);
          }}
          config={strategyConfigs[strategy.id]}
        />
      ))}

      {!canManageStrategies && (
        <p className="text-xs text-muted-foreground mt-4">
          You don't have access to manage strategies.
        </p>
      )}
    </div>
  );
};
