import React, { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  LogIn,
  LogOut,
  ArrowLeft,
  Lock,
  Mail,
  Settings,
} from "lucide-react";
import {
  readyData,
  useApi,
  ExtensionSlot,
  usePluginClient,
  UserMenuItemsSlot,
  UserMenuItemsContext,
  useRuntimeConfig,
} from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { SETTINGS_ROOT_PATH, resolveRoute, userFacingErrorText } from "@checkstack/common";
import { z } from "zod";
import {
  hasSignedOAuthQuery,
  resolveOAuthRedirect,
  authorizationResumeUrl,
  rememberAuthorization,
} from "../lib/oauth-flow.logic";
import {
  Button,
  Input,
  FormRow,
  CardContent,
  CardFooter,
  UserMenu,
  DropdownMenuItem,
  QueryErrorState,
  usePerformance,
  cn,
  Subheading,
  linkClass, standaloneLinkClass,
  useFormErrors,
} from "@checkstack/ui";
import { authApiRef, EnabledAuthStrategy } from "../api";
import { useEnabledStrategies } from "../hooks/useEnabledStrategies";
import { getAuthClientLazy } from "../lib/auth-client";
import { SocialProviderButton } from "./SocialProviderButton";
import {
  formFieldProps,
  providerActionOf,
  splitStrategies,
} from "./sign-in-flow.logic";
import { SignInMethodSlot } from "@checkstack/auth-common";
import {
  AuthCardLoading,
  AuthFailure,
  AuthLandingCard,
  AuthMessageCard,
} from "./AuthLandingCard";
import { SIGN_IN_FAILED, signInFailureText } from "./auth-failure.logic";
import { safeReturnPath } from "./return-to.logic";
import { PasswordField } from "./PasswordField";
import { AuthCardHeader } from "./AuthCardHeader";

/** What a sign-in method with its own form answers. */
const formAnswerSchema = z.object({
  success: z.boolean().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});

/**
 * A full page load, so the whole app starts with the new session. The caller
 * leaves its button busy until the browser is gone.
 */
const openPage = (target: string) => {
  globalThis.location.href = target;
};

export const LoginPage = () => {
  const [activeStrategy, setActiveStrategy] = useState<
    EnabledAuthStrategy | undefined
  >();
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const authApi = useApi(authApiRef);
  const { baseUrl } = useRuntimeConfig();
  const authClient = usePluginClient(AuthApi);
  const {
    strategies,
    loading: strategiesLoading,
    error: strategiesError,
    retry: retryStrategies,
  } = useEnabledStrategies();
  // Query: Registration status. Only decides whether to offer the sign-up
  // link; until it is read (or when it fails) the link stays (the register
  // page itself checks again).
  const registrationData = readyData(
    authClient.getRegistrationStatus.useGatedQuery({}),
  );
  const registrationAllowed = registrationData?.allowRegistration ?? true;

  const formErrors = useFormErrors();
  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(undefined);
    const fail = (failure: unknown) => {
      setError(signInFailureText({ error: failure }));
      setLoading(false);
    };
    try {
      // Login step of an MCP client's OAuth flow: the auth client's
      // `oauthProviderClient()` plugin attaches the signed query, and the
      // server answers the sign-in with the next step of the authorization
      // (consent screen or the client's redirect URI) instead of a session.
      if (hasSignedOAuthQuery(globalThis.location.search)) {
        const res = await getAuthClientLazy().signIn.email({ email, password });
        if (res.error) fail(res.error);
        else openPage(resolveOAuthRedirect(res.data) ?? "/");
        return;
      }
      const { error } = await authApi.signIn(email, password);
      if (error) fail(error);
      else openPage(safeReturnPath({ search: globalThis.location.search }));
    } catch (error_) {
      fail(error_);
    }
  };

  const handleProviderClick = async (strategy: EnabledAuthStrategy) => {
    setError(undefined);
    const action = providerActionOf({ flow: strategy.clientFlow });

    switch (action.kind) {
      case "oauth": {
        try {
          await authApi.signInWithSocial(strategy.id);
        } catch (error_) {
          setError(userFacingErrorText({ error: error_, fallback: SIGN_IN_FAILED }));
        }
        return;
      }
      case "redirect": {
        // This method leaves the page and comes back without the signed query:
        // keep an AI tool's authorization for after the sign-in.
        const resume = authorizationResumeUrl({ search: globalThis.location.search, baseUrl });
        if (resume) rememberAuthorization({ url: resume, storage: globalThis.sessionStorage });
        // A backend address, not a page of the app: only a full load reaches it.
        openPage(action.target);
        return;
      }
      case "form":
      case "custom": {
        setActiveStrategy(strategy);
        setFormValues({});
        return;
      }
      case "unavailable": {
        return;
      }
    }
  };

  const handleCustomFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const flow = activeStrategy?.clientFlow;
    if (flow?.type !== "form") return;

    setLoading(true);
    setError(undefined);
    try {
      const response = await fetch(flow.target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formValues),
      });
      const resume = authorizationResumeUrl({ search: globalThis.location.search, baseUrl });
      if (response.redirected) {
        // A refusal is a redirect to a page that says why; keep it.
        if (resume) rememberAuthorization({ url: resume, storage: globalThis.sessionStorage });
        openPage(response.url);
        return;
      }
      const answer = formAnswerSchema.safeParse(
        // An answer without a body says nothing but its status.
        await response.json().catch(() => ({ success: response.ok })),
      );
      const { success, error: refusal } = answer.success ? answer.data : {};
      if (response.ok && success === true) {
        // An AI tool waiting for this sign-in gets its authorization back.
        openPage(resume ?? safeReturnPath({ search: globalThis.location.search }));
        return;
      }
      setError(
        userFacingErrorText({
          error: { status: response.status, message: refusal?.message ?? "" },
          fallback: SIGN_IN_FAILED,
        }),
      );
    } catch (error_) {
      setError(userFacingErrorText({ error: error_, fallback: SIGN_IN_FAILED }));
    }
    setLoading(false);
  };

  // The email and password method is the page's own form; every other method
  // is a button. Decided by the declared kind, never by an id.
  const { password: credentialStrategy, providers: providerStrategies } =
    splitStrategies({ strategies });
  const hasCredential = !!credentialStrategy;
  const hasProviders = providerStrategies.length > 0;

  if (strategiesLoading) return <AuthCardLoading />;

  const lock = <Lock className="h-5 w-5 text-muted-foreground" />;

  // The sign-in methods could not be read: never claim none are enabled.
  if (strategiesError) {
    return (
      <AuthLandingCard>
        <AuthCardHeader icon={lock} title="Sign in to your account" />
        <CardContent>
          <QueryErrorState
            error={strategiesError}
            onRetry={retryStrategies}
            resource="the sign-in methods"
          />
        </CardContent>
      </AuthLandingCard>
    );
  }

  if (strategies.length === 0) {
    return (
      <AuthMessageCard
        icon={lock}
        title="Nobody can sign in right now"
        description="Every sign-in method is turned off. Ask an administrator to turn one on."
        action={
          <Button className="w-full" onClick={retryStrategies}>
            Check again
          </Button>
        }
      />
    );
  }

  return (
    <AuthLandingCard>
      <AuthCardHeader
        icon={lock}
        title="Sign in to your account"
        description={
          hasCredential && hasProviders
            ? "Choose how you want to sign in."
            : hasCredential
              ? "Enter your email and password."
              : "Continue with your account."
        }
      />
      <CardContent>
        <div className="space-y-4">
          {error && <AuthFailure>{error}</AuthFailure>}

          {/* Main Login Options */}
          {!activeStrategy && (
            <>
              {/* Internal Credential Form */}
              {hasCredential && (
                <form
                  className="grid gap-4"
                  {...formErrors.formProps({
                    onSubmit: (e) => void handleCredentialLogin(e),
                  })}
                >
                  <FormRow label="Email" htmlFor="email" error={formErrors.errorOf("email")}>
                    <Input
                      leadingIcon={<Mail />}
                      id="email"
                      placeholder="name@example.com"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </FormRow>
                  <FormRow
                    label="Password"
                    htmlFor="password"
                    error={formErrors.errorOf("password")}
                  >
                    <PasswordField
                      leadingIcon={<Lock />}
                      id="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </FormRow>
                  <div className="text-right">
                    <Link
                      to={resolveRoute(authRoutes.routes.forgotPassword)}
                      className={cn(standaloneLinkClass, "text-sm")}
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? "Signing in..." : "Sign in"}
                  </Button>
                </form>
              )}

              {/* Separator */}
              {hasCredential && hasProviders && (
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-card px-2 text-muted-foreground">
                      Or continue with
                    </span>
                  </div>
                </div>
              )}

              {/* Provider Buttons (OAuth, Redirect, or trigger Form view) */}
              {hasProviders && (
                <div className="space-y-2">
                  {providerStrategies.map((strategy) => (
                    <SocialProviderButton
                      key={strategy.id}
                      label={strategy.label}
                      unavailable={
                        providerActionOf({ flow: strategy.clientFlow })
                          .kind === "unavailable"
                      }
                      icon={strategy.icon}
                      onClick={() => handleProviderClick(strategy)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {/* Custom method view: a collected-fields form, or a plugin-rendered flow */}
          {activeStrategy?.clientFlow &&
            (activeStrategy.clientFlow.type === "form" ||
              activeStrategy.clientFlow.type === "custom") && (
              <ActiveMethodView
                strategy={activeStrategy}
                formValues={formValues}
                setFormValues={setFormValues}
                loading={loading}
                onSubmit={handleCustomFormSubmit}
                onBack={() => {
                  setActiveStrategy(undefined);
                  setError(undefined);
                }}
                returnPath={safeReturnPath({
                  search: globalThis.location.search,
                })}
              />
            )}
        </div>
      </CardContent>
      {registrationAllowed &&
        strategies.some((s) => s.requiresManualRegistration) && (
          <CardFooter className="flex justify-center border-t border-border mt-4 pt-4">
            <div className="text-sm">
              Don't have an account?{" "}
              <Link
                to={resolveRoute(authRoutes.routes.register)}
                className={cn(linkClass, "font-medium")}
              >
                Sign up
              </Link>
            </div>
          </CardFooter>
        )}
      {!registrationAllowed && (
        <CardFooter className="mt-4 flex justify-center border-t border-border pt-4 text-sm text-muted-foreground">
          No account yet? Ask an administrator to create one.
        </CardFooter>
      )}
    </AuthLandingCard>
  );
};

export const LogoutMenuItem = (_props: UserMenuItemsContext) => {
  const authApi = useApi(authApiRef);

  return (
    <DropdownMenuItem
      onClick={() => authApi.signOut()}
      icon={<LogOut className="h-4 w-4" />}
    >
      Sign out
    </DropdownMenuItem>
  );
};

/**
 * Account menu link to Settings (SPA navigation). One entry for every
 * personal page (profile, notifications, appearance, API tokens): the menu
 * header already links the profile itself.
 */
export const SettingsMenuItem = (_props: UserMenuItemsContext) => {
  const navigate = useNavigate();
  return (
    <DropdownMenuItem
      onClick={() => void navigate(SETTINGS_ROOT_PATH)}
      icon={<Settings className="h-4 w-4" />}
    >
      Settings
    </DropdownMenuItem>
  );
};

export const LoginNavbarAction = () => {
  const authApi = useApi(authApiRef);
  const { data: session, isPending } = authApi.useSession();
  const { isLowPower } = usePerformance();

  if (isPending) {
    return (
      <div
        className={cn(
          "w-20 h-8 bg-muted rounded-md",
          !isLowPower && "animate-pulse",
        )}
      />
    );
  }

  if (session?.user) {
    // The account menu: profile header (rendered by UserMenu) plus the item
    // slot (profile, notification preferences, appearance, help, about, sign
    // out), ordered by each extension's `order`. Feature navigation lives in the left sidebar
    // (routes that declare `nav` metadata).
    const menuContext: UserMenuItemsContext = { userId: session.user.id };

    return (
      <UserMenu
        user={session.user}
        profileHref={resolveRoute(authRoutes.routes.profile)}
      >
        <ExtensionSlot slot={UserMenuItemsSlot} context={menuContext} />
      </UserMenu>
    );
  }

  return (
    <Button variant="secondary" size="sm" className="flex items-center" asChild>
      <Link to={resolveRoute(authRoutes.routes.login)}>
        <LogIn className="mr-2 h-4 w-4" />
        Sign in
      </Link>
    </Button>
  );
};

/** The body of a sign-in method that is not a plain button: a form or a plugin-rendered flow. */
export const ActiveMethodView: React.FC<{
  strategy: EnabledAuthStrategy;
  formValues: Record<string, string>;
  setFormValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  loading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onBack: () => void;
  returnPath: string;
}> = ({
  strategy,
  formValues,
  setFormValues,
  loading,
  onSubmit,
  onBack,
  returnPath,
}) => {
  const formErrors = useFormErrors();
  const flow = strategy.clientFlow;
  const header = (
    <>
      <div className="flex items-center mb-2">
        <Button
          variant="ghost"
          size="sm"
          className="p-0 h-auto hover:bg-transparent -ml-1 text-muted-foreground hover:text-foreground"
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          Back
        </Button>
      </div>
      <div className="space-y-2">
        <Subheading headingLevel={4}>Sign in with {strategy.label}</Subheading>
        {strategy.description && (
          <p className="text-xs text-muted-foreground">
            {strategy.description}
          </p>
        )}
      </div>
    </>
  );

  if (flow?.type === "custom") {
    return (
      <div className="space-y-4">
        {header}
        <ExtensionSlot
          slot={SignInMethodSlot}
          context={{
            slotId: flow.slot,
            strategyId: strategy.id,
            label: strategy.label,
            target: flow.target,
            returnPath,
          }}
        />
      </div>
    );
  }
  if (flow?.type !== "form") return;

  return (
    <form className="space-y-4" {...formErrors.formProps({ onSubmit })}>
      {header}
      {flow.fields.map((field) => {
        const props = formFieldProps({ field });
        return (
          <FormRow
            key={field.name}
            label={field.label}
            htmlFor={field.name}
            {...(field.description ? { hint: field.description } : {})}
            error={formErrors.errorOf(field.name)}
          >
            <Input
              id={field.name}
              name={field.name}
              type={props.type}
              placeholder={props.placeholder}
              autoComplete={props.autoComplete}
              required={props.required}
              value={formValues[field.name] || ""}
              onChange={(e) =>
                setFormValues((prev) => ({
                  ...prev,
                  [field.name]: e.target.value,
                }))
              }
            />
          </FormRow>
        );
      })}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? "Signing in..." : (flow.submitLabel ?? "Sign in")}
      </Button>
    </form>
  );
};
