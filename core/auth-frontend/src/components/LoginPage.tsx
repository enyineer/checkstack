import React, { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  LogIn,
  LogOut,
  AlertCircle,
  ArrowLeft,
  Lock,
  Settings,
} from "lucide-react";
import {
  readyData,
  useApi,
  ExtensionSlot,
  usePluginClient,
  UserMenuItemsSlot,
  UserMenuItemsContext,
} from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { SETTINGS_ROOT_PATH, resolveRoute } from "@checkstack/common";
import {
  hasSignedOAuthQuery,
  resolveOAuthRedirect,
} from "../lib/oauth-flow.logic";
import {
  Button,
  Input,
  Label,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  UserMenu,
  DropdownMenuItem,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  usePerformance,
  cn,
} from "@checkstack/ui";
import { useToast, withToast } from "@checkstack/ui";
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
import { AuthLandingCard } from "./AuthLandingCard";
import { safeReturnPath } from "./return-to.logic";
import { PasswordField } from "./PasswordField";

export const LoginPage = () => {
  const [activeStrategy, setActiveStrategy] = useState<
    EnabledAuthStrategy | undefined
  >();
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const navigate = useNavigate();
  const authApi = useApi(authApiRef);
  const authClient = usePluginClient(AuthApi);
  const {
    strategies,
    loading: strategiesLoading,
    error: strategiesError,
  } = useEnabledStrategies();
  const toast = useToast();
  const { isLowPower } = usePerformance();

  // Query: Registration status. Only decides whether to offer the sign-up
  // link; until it is read (or when it fails) the link stays (the register
  // page itself checks again).
  const registrationData = readyData(
    authClient.getRegistrationStatus.useGatedQuery({}),
  );
  const registrationAllowed = registrationData?.allowRegistration ?? true;

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(undefined);
    try {
      // Login step of an MCP client's OAuth flow: the auth client's
      // `oauthProviderClient()` plugin attaches the signed query, and the
      // server answers the sign-in with the next step of the authorization
      // (consent screen or the client's redirect URI) instead of a session.
      if (hasSignedOAuthQuery(globalThis.location.search)) {
        const res = await getAuthClientLazy().signIn.email({ email, password });
        if (res.error) {
          setError(res.error.message || res.error.statusText);
          return;
        }
        globalThis.location.href = resolveOAuthRedirect(res.data) ?? "/";
        return;
      }
      const { error } = await authApi.signIn(email, password);
      if (error) {
        setError(error.message);
      } else {
        globalThis.location.href = safeReturnPath({
          search: globalThis.location.search,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleProviderClick = async (strategy: EnabledAuthStrategy) => {
    setError(undefined);
    const action = providerActionOf({ flow: strategy.clientFlow });

    switch (action.kind) {
      case "oauth": {
        const started = await withToast(
          toast,
          authApi.signInWithSocial(strategy.id),
          { fail: "Failed to initialize social login" },
        );
        if (!started.ok) setError("Failed to initialize social login");
        return;
      }
      case "redirect": {
        navigate(action.target);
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
    const submit = async () => {
      const response = await fetch(flow.target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formValues),
      });

      if (response.redirected) {
        globalThis.location.href = response.url;
        return;
      }

      if (response.ok) {
        const data = await response.json().catch(() => ({ success: true }));
        if (data.success) {
          globalThis.location.href = safeReturnPath({
            search: globalThis.location.search,
          });
          return;
        }
        setError(data.error?.message || "Authentication failed");
      } else {
        const data = await response.json().catch(() => ({}));
        setError(data.error?.message || "Authentication failed");
      }
    };
    try {
      await withToast(toast, submit(), { fail: "Sign-in failed" });
    } finally {
      setLoading(false);
    }
  };

  // The email and password method is the page's own form; every other method
  // is a button. Decided by the declared kind, never by an id.
  const { password: credentialStrategy, providers: providerStrategies } =
    splitStrategies({ strategies });
  const hasCredential = !!credentialStrategy;
  const hasProviders = providerStrategies.length > 0;

  // Loading state
  if (strategiesLoading) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <AuthLandingCard>
          <CardContent className="pt-6">
            <div className="space-y-4">
              <div
                className={cn(
                  "h-4 bg-muted rounded",
                  !isLowPower && "animate-pulse",
                )}
              />
              <div
                className={cn(
                  "h-10 bg-muted rounded",
                  !isLowPower && "animate-pulse",
                )}
              />
              <div
                className={cn(
                  "h-10 bg-muted rounded",
                  !isLowPower && "animate-pulse",
                )}
              />
              <div
                className={cn(
                  "h-10 bg-muted rounded",
                  !isLowPower && "animate-pulse",
                )}
              />
            </div>
          </CardContent>
        </AuthLandingCard>
      </div>
    );
  }

  // The sign-in methods could not be read: never claim none are enabled.
  if (strategiesError) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <AuthLandingCard>
          <CardHeader className="flex flex-col space-y-1 items-center">
            <div className="grid size-12 place-items-center rounded-lg bg-surface-inset">
              <Lock className="h-5 w-5 text-muted-foreground" />
            </div>
            <CardTitle as="h1">Sign in to your account</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="error">
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Sign-in methods could not be loaded</AlertTitle>
                <AlertDescription>{strategiesError.message}</AlertDescription>
              </AlertContent>
            </Alert>
          </CardContent>
        </AuthLandingCard>
      </div>
    );
  }

  // No strategies enabled
  if (strategies.length === 0) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <AuthLandingCard>
          <CardHeader className="flex flex-col space-y-1 items-center">
            <div className="grid size-12 place-items-center rounded-lg bg-surface-inset">
              <Lock className="h-5 w-5 text-muted-foreground" />
            </div>
            <CardTitle as="h1">Authentication unavailable</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="warning">
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>No authentication methods enabled</AlertTitle>
                <AlertDescription>
                  Please contact your system administrator to enable
                  authentication methods.
                </AlertDescription>
              </AlertContent>
            </Alert>
          </CardContent>
        </AuthLandingCard>
      </div>
    );
  }

  return (
    <div className="min-h-[80dvh] flex items-center justify-center">
      <AuthLandingCard>
        <CardHeader className="flex flex-col space-y-1 items-center">
          <div className="grid size-12 place-items-center rounded-lg bg-surface-inset">
            <Lock className="h-5 w-5 text-muted-foreground" />
          </div>
          <CardTitle as="h1">Sign in to your account</CardTitle>
          <CardDescription>
            {hasCredential && hasProviders
              ? "Choose your preferred sign-in method"
              : hasCredential
                ? "Enter your credentials to access the dashboard"
                : "Continue with your account"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {/* Registration Disabled Banner */}
            {!registrationAllowed && (
              <Alert variant="warning">
                <AlertIcon>
                  <AlertCircle className="h-4 w-4" />
                </AlertIcon>
                <AlertContent>
                  <AlertTitle>Registration disabled</AlertTitle>
                  <AlertDescription>
                    New user registration is currently disabled. Please contact
                    an administrator if you need access.
                  </AlertDescription>
                </AlertContent>
              </Alert>
            )}

            {/* Generic Error Alert */}
            {error && (
              <Alert variant="warning">
                <AlertIcon>
                  <AlertCircle className="h-4 w-4" />
                </AlertIcon>
                <AlertContent>
                  <AlertDescription>{error}</AlertDescription>
                </AlertContent>
              </Alert>
            )}

            {/* Main Login Options */}
            {!activeStrategy && (
              <>
                {/* Internal Credential Form */}
                {hasCredential && (
                  <form className="space-y-4" onSubmit={handleCredentialLogin}>
                    <div className="space-y-2">
                      <Label htmlFor="email">Email</Label>
                      <Input
                        id="email"
                        placeholder="name@example.com"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="password">Password</Label>
                      <PasswordField
                        id="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <div className="text-right">
                        <Link
                          to={resolveRoute(authRoutes.routes.forgotPassword)}
                          className="text-sm text-primary hover:underline"
                        >
                          Forgot password?
                        </Link>
                      </div>
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>
                      {loading ? "Signing In..." : "Sign in"}
                    </Button>
                  </form>
                )}

                {/* Separator */}
                {hasCredential && hasProviders && (
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t border-border/60" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-surface px-2 text-muted-foreground">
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
            <CardFooter className="flex justify-center border-t border-border/60 mt-4 pt-4">
              <div className="text-sm">
                Don't have an account?{" "}
                <Link
                  to={resolveRoute(authRoutes.routes.register)}
                  className="underline text-primary hover:text-primary/90 font-medium"
                >
                  Sign up
                </Link>
              </div>
            </CardFooter>
          )}
      </AuthLandingCard>
    </div>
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
    <Link to={resolveRoute(authRoutes.routes.login)}>
      <Button variant="secondary" size="sm" className="flex items-center">
        <LogIn className="mr-2 h-4 w-4" />
        Sign in
      </Button>
    </Link>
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
        <h4 className="font-medium text-sm">Log in with {strategy.label}</h4>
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
    <form className="space-y-4" onSubmit={onSubmit}>
      {header}
      {flow.fields.map((field) => {
        const props = formFieldProps({ field });
        return (
          <div key={field.name} className="space-y-2">
            <Label htmlFor={field.name}>{field.label}</Label>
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
            {field.description && (
              <p className="text-xs text-muted-foreground">
                {field.description}
              </p>
            )}
          </div>
        );
      })}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? "Processing..." : (flow.submitLabel ?? "Continue")}
      </Button>
    </form>
  );
};
