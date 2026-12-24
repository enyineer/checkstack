import React, { useState } from "react";
import { LinkHorizontal} from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  Button,
  CancelButton,
  DynamicIcon,
  Input,
  Label,
  SettingsSection,
  StatusBadge,
  formatDate,
  LoadingSpinner,
  QueryBoundary,
  useFormErrors,
  FormError,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
  usePluginQueryInvalidation,
} from "@checkstack/frontend-api";
import {
  AuthApi,
  authRoutes,
  isPasswordAccountProvider,
  LINK_INTENT_PARAM,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { getAuthClientLazy } from "../lib/auth-client";
import {
  connectRedirectUrl,
  describeAuthError,
  planConnect,
  refreshAfterFormConnect,
  type ConnectPlan,
} from "./sign-in-methods.logic";
import { forgetSignInMessage, peekSignInMessage } from "./sign-in-message";

type FormPlan = Extract<ConnectPlan, { kind: "form" }>;

/**
 * Settings > Profile > Sign-in methods: the methods connected to the caller's
 * account and a Connect button for every other enabled one. Checkstack never
 * links accounts by email, so this is how a user adds a second way to sign in.
 */
export const SignInMethodsCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const refreshPlugin = usePluginQueryInvalidation();
  const [error, setError] = useState<string>();
  const [connecting, setConnecting] = useState<string>();
  const [formFor, setFormFor] = useState<{ id: string; plan: FormPlan }>();
  const [formValues, setFormValues] = useState<Record<string, string>>({});

  const strategiesRead = authClient.getEnabledStrategies.useGatedQuery({});
  const mineRead = authClient.listMySignInMethods.useGatedQuery({});
  // The list below renders only once both reads are ready (QueryBoundary).
  const strategies = readyData(strategiesRead) ?? [];
  const mine = readyData(mineRead);
  const linkIntentMutation = authClient.createLinkIntent.useMutation({
    toast: { fail: "Could not start connecting" },
  });

  const linked = new Map(
    (mine?.methods ?? []).map((m) => [m.providerId, m.linkedAt]),
  );
  const nameOf = (providerId: string) =>
    strategies.find((s) => s.id === providerId)?.label ??
    (isPasswordAccountProvider({ providerId }) ? "Email and password" : providerId);

  const profileUrl = `${globalThis.location?.origin ?? ""}${resolveRoute(
    authRoutes.routes.profileSection,
    { section: "sign-in-methods" },
  )}`;

  const connect = async ({ id, plan }: { id: string; plan: ConnectPlan }) => {
    setError(undefined);
    if (plan.kind === "unsupported") return;
    if (plan.kind === "oauth") {
      setConnecting(id);
      const result = await getAuthClientLazy().linkSocial({
        provider: id,
        callbackURL: profileUrl,
        errorCallbackURL: `${globalThis.location.origin}${resolveRoute(authRoutes.routes.error)}`,
      });
      if (result.error) {
        setError(result.error.message ?? "Could not start connecting");
        setConnecting(undefined);
      }
      return;
    }
    if (plan.kind === "form") {
      setFormFor({ id, plan });
      setFormValues({});
      return;
    }
    setConnecting(id);
    try {
      const { token } = await linkIntentMutation.mutateAsync({ providerId: id });
      globalThis.location.href = connectRedirectUrl({
        target: plan.target,
        token,
        origin: globalThis.location.origin,
      });
    } catch {
      setConnecting(undefined);
    }
  };

  const formErrors = useFormErrors();
  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formFor) return;
    setError(undefined);
    setConnecting(formFor.id);
    try {
      const { token } = await linkIntentMutation.mutateAsync({
        providerId: formFor.id,
      });
      const response = await fetch(formFor.plan.target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formValues, [LINK_INTENT_PARAM]: token }),
      });
      if (response.redirected) {
        // A refusal redirects to the sign-in error page. Say here what it would.
        const failure = new URL(response.url).searchParams.get("error");
        const message = peekSignInMessage();
        forgetSignInMessage();
        setError(describeAuthError({ error: failure ?? undefined, message }).message);
        return;
      }
      const data: unknown = await response.json().catch(() => ({}));
      const ok =
        response.ok &&
        typeof data === "object" &&
        data !== null &&
        "linked" in data &&
        data.linked === true;
      if (!ok) {
        setError("Could not connect this sign-in method.");
        return;
      }
      setFormFor(undefined);
      await refreshAfterFormConnect({ refreshPlugin });
    } catch {
      // The mutation toast already reported a failure to start.
    } finally {
      setConnecting(undefined);
    }
  };

  const connectable = strategies.filter(
    (s) => !linked.has(s.id) && s.supportsConnect,
  );

  return (
    <SettingsSection
      id="sign-in-methods"
      title="Sign-in methods"
      description="Ways you can sign in to this account. Checkstack never connects accounts because an email matches; connect each method here."
    >
      <div className="space-y-4">
        {error && (
          <Alert tone="danger">
            <AlertContent>
              <AlertDescription>{error}</AlertDescription>
            </AlertContent>
          </Alert>
        )}
        <QueryBoundary
          query={mineRead}
          queries={[strategiesRead]}
          resource="your sign-in methods"
          loading={
            <div className="flex justify-center py-4">
              <LoadingSpinner />
            </div>
          }
        >
          {() => (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {[...linked.entries()].map(([providerId, linkedAt]) => (
            <li
              key={providerId}
              className="flex items-center justify-between gap-3 px-3 py-2"
            >
              <span className="text-sm font-medium">{nameOf(providerId)}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Connected {formatDate(linkedAt)}
                <StatusBadge status="up" size="sm" label="Connected" />
              </span>
            </li>
          ))}
          {connectable.map((strategy) => {
            const plan = planConnect({
              clientFlow: strategy.clientFlow,
              supportsConnect: strategy.supportsConnect,
            });
            return (
              <li
                key={strategy.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <span className="flex items-center gap-2 text-sm">
                  {strategy.icon && (
                    <DynamicIcon name={strategy.icon} className="h-4 w-4" />
                  )}
                  {strategy.label}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={connecting !== undefined}
                  onClick={() => void connect({ id: strategy.id, plan })}
                >
                  <LinkHorizontal className="mr-2 h-4 w-4" />
                  {connecting === strategy.id ? "Connecting..." : "Connect"}
                </Button>
              </li>
            );
          })}
        </ul>
          )}
        </QueryBoundary>
        {formFor && (
          <form
            className="space-y-3 rounded-md border border-border bg-card p-3"
            {...formErrors.formProps({ onSubmit: (e) => void submitForm(e) })}
          >
            <p className="text-sm font-medium">
              Connect {nameOf(formFor.id)}
            </p>
            {formFor.plan.fields.map((field) => (
              <div key={field.name} className="space-y-1">
                <Label htmlFor={`connect-${field.name}`}>{field.label}</Label>
                <Input
                  id={`connect-${field.name}`}
                  type={field.type}
                  placeholder={field.placeholder}
                  value={formValues[field.name] ?? ""}
                  onChange={(e) =>
                    setFormValues((prev) => ({
                      ...prev,
                      [field.name]: e.target.value,
                    }))
                  }
                  required
                />
                <FormError>{formErrors.errorOf(`connect-${field.name}`)}</FormError>
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <CancelButton size="sm" onClick={() => setFormFor(undefined)} />
              <Button type="submit" size="sm" disabled={connecting !== undefined}>
                Connect
              </Button>
            </div>
          </form>
        )}
      </div>
    </SettingsSection>
  );
};
