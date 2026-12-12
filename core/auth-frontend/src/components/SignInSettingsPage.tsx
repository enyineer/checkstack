import React from "react";
import {
  readyData,
  useApi,
  accessApiRef,
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  LoadingSpinner,
  QueryErrorState,
  SettingsPageLayout,
} from "@checkstack/ui";
import { authAccess, AuthApi } from "@checkstack/auth-common";
import type { AuthStrategy } from "../api";
import { StrategiesTab } from "./StrategiesTab";
import { McpServerTab } from "./McpServerTab";
import { RegistrationSection } from "./RegistrationSection";

/**
 * Settings > Organization > Sign-in (`/settings/sign-in/<section>`): sign-in
 * strategies, self-registration and the MCP server (the OAuth authorization
 * server AI clients use). Section gates live in `signInSettingsPage`.
 */
export const SignInSettingsPage: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const canManageStrategies = accessApi.useAccess(authAccess.strategies);
  const showStrategies = useSettingsSectionShown("strategies");
  const showRegistration = useSettingsSectionShown("registration");
  const showMcp = useSettingsSectionShown("mcp");

  const strategiesRead = authClient.getStrategies.useGatedQuery(
    {},
    { enabled: canManageStrategies.allowed && showStrategies },
  );
  const { refetch } = strategiesRead;
  const strategies = readyData(strategiesRead) ?? [];

  return (
    <SettingsPageLayout title="Sign-in">
      {showStrategies && strategiesRead.state === "error" ? (
        <QueryErrorState
          error={strategiesRead.error}
          onRetry={() => void refetch()}
          resource="sign-in strategies"
        />
      ) : showStrategies && strategiesRead.state === "loading" ? (
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      ) : showStrategies && (
        <StrategiesTab
          strategies={strategies as AuthStrategy[]}
          canManageStrategies={canManageStrategies.allowed}
          onDataChange={async () => {
            await refetch();
          }}
        />
      )}
      {showRegistration && <RegistrationSection />}
      {showMcp && <McpServerTab canManage={canManageStrategies.allowed} />}
    </SettingsPageLayout>
  );
};
