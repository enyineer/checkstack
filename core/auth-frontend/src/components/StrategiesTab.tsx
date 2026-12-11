import React, { useState } from "react";
import {
  Button,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  useToast,
  usePerformance,
  useEditorForm,
} from "@checkstack/ui";
import { Shield, RefreshCw } from "lucide-react";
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
  const { isLowPower } = usePerformance();

  const [reloading, setReloading] = useState(false);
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

  // Mutations
  const updateStrategyMutation = authClient.updateStrategy.useMutation({
    toast: { ok: "Strategy updated", fail: "Failed to update strategy" },
    onSuccess: () => {
      setLockoutMessage(undefined);
      void onDataChange();
    },
    onError: (error) => {
      if ("code" in error && error.code === "PRECONDITION_FAILED") {
        setLockoutMessage(error.message);
      }
    },
  });

  const reloadAuthMutation = authClient.reloadAuth.useMutation({
    toast: { ok: "Authentication system reloaded", fail: "Failed to reload auth" },
    onSuccess: () => {
      void onDataChange();
      setReloading(false);
    },
    onError: () => {
      setReloading(false);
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
    toast.success(
      "Configuration saved successfully! Click 'Reload authentication' to apply changes."
    );
  };

  const handleReloadAuth = () => {
    setReloading(true);
    reloadAuthMutation.mutate({});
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
      <div className="flex justify-end">
        <Button
          variant="secondary"
          onClick={handleReloadAuth}
          disabled={!canManageStrategies || reloading}
          className="gap-2"
        >
          <RefreshCw
            className={`h-4 w-4 ${reloading && !isLowPower ? "animate-spin" : ""}`}
          />
          {reloading ? "Reloading..." : "Reload sign-in"}
        </Button>
      </div>

      {hasNoEnabled && (
        <Alert variant="warning">
          <AlertIcon>
            <Shield className="h-4 w-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>No authentication strategies enabled</AlertTitle>
            <AlertDescription>
              You won't be able to log in! Please enable at least one
              authentication strategy and reload authentication.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <Alert>
        <AlertIcon>
          <Shield className="h-4 w-4" />
        </AlertIcon>
        <AlertContent>
          <AlertDescription>
            Changes to sign-in strategies take effect after you select "Reload
            sign-in". This reloads authentication without a restart.
          </AlertDescription>
        </AlertContent>
      </Alert>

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
