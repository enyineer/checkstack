import React, { useState } from "react";
import {
  Button,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  useToast,
  toastError,
  usePerformance,
  useInitOnceForKey,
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
  const [expandedStrategy, setExpandedStrategy] = useState<string>();
  const [strategyConfigs, setStrategyConfigs] = useState<
    Record<string, Record<string, unknown>>
  >({});

  // Seed the editable per-strategy configs once per set of strategies. Keying
  // on the strategy-id list re-seeds when a strategy is added/removed but
  // ignores background refetches that return the same set, so an in-progress
  // strategy-config edit is not wiped when the strategies query refetches.
  useInitOnceForKey(
    strategies,
    strategies.map((s) => s.id).join(","),
    (list) => {
      const configs: Record<string, Record<string, unknown>> = {};
      for (const strategy of list) {
        configs[strategy.id] = strategy.config || {};
      }
      setStrategyConfigs(configs);
    },
  );

  // Mutations
  const updateStrategyMutation = authClient.updateStrategy.useMutation({
    onSuccess: () => {
      toast.success("Strategy updated");
      void onDataChange();
    },
    onError: (error) => {
      toastError(toast, "Failed to update strategy", error);
    },
  });

  const reloadAuthMutation = authClient.reloadAuth.useMutation({
    onSuccess: () => {
      toast.success("Authentication system reloaded");
      void onDataChange();
      setReloading(false);
    },
    onError: (error) => {
      toastError(toast, "Failed to reload auth", error);
      setReloading(false);
    },
  });

  const handleToggleStrategy = async (strategyId: string, enabled: boolean) => {
    await updateStrategyMutation.mutateAsync({ id: strategyId, enabled });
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
      <div className="flex justify-end">
        <Button
          variant="outline"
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
