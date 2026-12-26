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
import { RegistrationSection } from "./RegistrationSection";

/**
 * Settings > Organization > Sign-in (`/settings/sign-in/<section>`): how people
 * sign in and whether they may create an account. Section gates live in `signInSettingsPage`.
 */
export const SignInSettingsPage: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const canManageStrategies = accessApi.useAccess(authAccess.strategies);
  const showStrategies = useSettingsSectionShown("strategies");
  const showRegistration = useSettingsSectionShown("registration");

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
          resource="the sign-in methods"
        />
      ) : showStrategies && strategiesRead.state === "loading" ? (
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      ) : showStrategies && (
        <StrategiesTab
          strategies={strategies as AuthStrategy[]}
          canManageStrategies={canManageStrategies.allowed}
        />
      )}
      {showRegistration && <RegistrationSection />}
    </SettingsPageLayout>
  );
};
