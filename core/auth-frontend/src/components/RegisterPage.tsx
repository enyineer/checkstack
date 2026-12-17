import React, { useState, useMemo } from "react";
import { Link } from "react-router";
import { AlertCircle } from "lucide-react";
import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "../api";
import { AuthApi, authRoutes, passwordSchema } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  Button,
  Input,
  Label,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  useToast,
  withToast,
  usePerformance,
  cn,
} from "@checkstack/ui";
import { useEnabledStrategies } from "../hooks/useEnabledStrategies";
import { SocialProviderButton } from "./SocialProviderButton";
import { getAuthClientLazy } from "../lib/auth-client";

export const RegisterPage = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const authApi = useApi(authApiRef);
  const authClient = usePluginClient(AuthApi);
  const {
    strategies,
    loading: strategiesLoading,
    error: strategiesError,
  } = useEnabledStrategies();
  const authBetterClient = getAuthClientLazy();
  const toast = useToast();
  const { isLowPower } = usePerformance();

  // Derive validation errors directly from password (no state/effect needed)
  const validationErrors = useMemo(() => {
    if (!password) return [];
    const result = passwordSchema.safeParse(password);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  }, [password]);

  // Query: Registration status
  // A failed read is reported below, never taken as "open" or "closed".
  const registrationRead = authClient.getRegistrationStatus.useGatedQuery({});
  const registrationData = readyData(registrationRead);
  const checkingRegistration = registrationRead.state === "loading";
  const registrationAllowed = registrationData?.allowRegistration ?? true;

  const handleCredentialRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate password before submitting
    const result = passwordSchema.safeParse(password);
    if (!result.success) {
      return;
    }

    setLoading(true);
    const signUp = await withToast(
      toast,
      authBetterClient.signUp.email({ name, email, password }),
      { fail: "Registration failed" },
    );
    if (signUp.ok) {
      if (signUp.value.error) {
        toast.error(signUp.value.error.message ?? "Registration failed");
      } else {
        // Use full page navigation to ensure session state refreshes in navbar
        globalThis.location.href = "/";
      }
    }
    setLoading(false);
  };

  const handleSocialRegister = async (provider: string) => {
    // Navigation will happen automatically after OAuth redirect
    await withToast(toast, authApi.signInWithSocial(provider), {
      fail: "Social registration failed",
    });
  };

  const credentialStrategy = strategies.find(
    (s) => s.id === "credential" || s.clientFlow?.type === "credential",
  );
  const socialStrategies = strategies.filter(
    (s) => !s.clientFlow || s.clientFlow.type === "oauth",
  );
  const hasCredential = !!credentialStrategy;
  const hasSocial = socialStrategies.length > 0;

  // Loading state
  if (strategiesLoading || checkingRegistration) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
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
        </Card>
      </div>
    );
  }

  // Registration is disabled
  if (!registrationAllowed) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="flex flex-col space-y-1 items-center">
            <CardTitle as="h1">Registration disabled</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="warning">
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>
                  Registration is currently disabled
                </AlertTitle>
                <AlertDescription>
                  New user registration has been disabled by the system
                  administrator. If you already have an account, please{" "}
                  <Link
                    to={resolveRoute(authRoutes.routes.login)}
                    className="underline text-primary hover:text-primary/90 font-medium"
                  >
                    sign in
                  </Link>
                  . Otherwise, please contact your administrator for assistance.
                </AlertDescription>
              </AlertContent>
            </Alert>
          </CardContent>
        </Card>
      </div>
    );
  }

  // The sign-in methods or the registration status could not be read: never
  // claim none are enabled (or that registration is closed).
  const loadError =
    strategiesError ??
    (registrationRead.state === "error" ? registrationRead.error : undefined);
  if (loadError) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="flex flex-col space-y-1 items-center">
            <CardTitle as="h1">Sign up</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="error">
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Registration could not be loaded</AlertTitle>
                <AlertDescription>{loadError.message}</AlertDescription>
              </AlertContent>
            </Alert>
          </CardContent>
        </Card>
      </div>
    );
  }

  // No strategies enabled
  if (strategies.length === 0) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="flex flex-col space-y-1 items-center">
            <CardTitle as="h1">Registration unavailable</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="warning">
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>
                  No authentication methods enabled
                </AlertTitle>
                <AlertDescription>
                  Please contact your system administrator to enable
                  authentication methods.
                </AlertDescription>
              </AlertContent>
            </Alert>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Check if any strategy requires manual registration
  const requiresRegistration = strategies.some(
    (s) => s.requiresManualRegistration
  );

  // If no strategy requires manual registration, inform the user
  if (!requiresRegistration) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="flex flex-col space-y-1 items-center">
            <CardTitle as="h1">Registration not required</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert>
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Automatic account creation</AlertTitle>
                <AlertDescription>
                  Accounts are automatically created when you sign in with one
                  of the available authentication methods. Please proceed to the{" "}
                  <Link
                    to="/auth/login"
                    className="underline text-primary hover:text-primary/90 font-medium"
                  >
                    login page
                  </Link>
                  .
                </AlertDescription>
              </AlertContent>
            </Alert>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[80dvh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="flex flex-col space-y-1 items-center">
          <CardTitle as="h1">Sign up</CardTitle>
          <CardDescription>
            {hasCredential && hasSocial
              ? "Choose your preferred registration method"
              : hasCredential
              ? "Enter your details to get started"
              : "Continue to create your account"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {/* Credential Registration Form */}
            {hasCredential && (
              <form className="space-y-4" onSubmit={handleCredentialRegister}>
                <div className="space-y-2">
                  <Label htmlFor="name">Name</Label>
                  <Input
                    id="name"
                    placeholder="John Doe"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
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
                  <Input
                    id="password"
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {validationErrors.length > 0 && (
                    <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
                      {validationErrors.map((validationError, i) => (
                        <li key={i} className="text-destructive">
                          {validationError}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-muted-foreground">
                    At least 8 characters with uppercase, lowercase, and number
                  </p>
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={loading || validationErrors.length > 0}
                >
                  {loading ? "Creating Account..." : "Create account"}
                </Button>
              </form>
            )}

            {/* Separator */}
            {hasCredential && hasSocial && (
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

            {/* Social Provider Buttons */}
            {hasSocial && (
              <div className="space-y-2">
                {socialStrategies.map((strategy) => (
                  <SocialProviderButton
                    key={strategy.id}
                    displayName={strategy.displayName}
                    icon={strategy.icon}
                    onClick={() => handleSocialRegister(strategy.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </CardContent>
        <CardFooter className="flex justify-center border-t border-border mt-4 pt-4">
          <div className="text-sm">
            Already have an account?{" "}
            <Link
              to={resolveRoute(authRoutes.routes.login)}
              className="underline text-primary hover:text-primary/90 font-medium"
            >
              Sign in
            </Link>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
};
