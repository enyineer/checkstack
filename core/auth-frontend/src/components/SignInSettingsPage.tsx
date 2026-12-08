import React from "react";
import {
  useApi,
  accessApiRef,
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { SettingsPageLayout } from "@checkstack/ui";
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

  const { data: strategies = [], refetch } = authClient.getStrategies.useQuery(
    {},
    { enabled: canManageStrategies.allowed && showStrategies },
  );

  return (
    <SettingsPageLayout title="Sign-in">
      {showStrategies && (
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
