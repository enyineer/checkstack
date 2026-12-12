import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router";
import { User, Mail, CheckCircle, AlertCircle } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  Button,
  Input,
  Label,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  usePerformance,
  cn,
  useEditorForm,
  SettingsPageLayout,
  SettingsSection,
  QueryErrorState,
} from "@checkstack/ui";
import { useSettingsSectionShown } from "@checkstack/frontend-api";
import { deriveInitial } from "./identity.logic";
import { useSessionContext } from "../lib/SessionProvider";
import { MySessionsCard } from "./sessions/MySessionsCard";
import { ConnectAiAgentCard } from "./ConnectAiAgentCard";
import { YourTeamsCard } from "./YourTeamsCard";
import { SignInMethodsCard } from "./SignInMethodsCard";
import { EmailVerifiedPill } from "./EmailVerifiedPill";
import { emailVerificationState } from "./sign-in-methods.logic";

/**
 * Settings > Personal > Profile: one column of section cards (account,
 * password, sessions and connected apps, connect an AI agent). Title and
 * description come from `profileSettingsPage` (auth-common).
 */

export const ProfilePage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState(false);

  const authClient = usePluginClient(AuthApi);
  const { isLowPower } = usePerformance();

  // The profile is a logged-in-only surface, but its route carries no access
  // rule (there is nothing role-specific about "my profile"). Resolve the
  // session first: guests are redirected to login instead of firing the
  // authenticated-only profile query into a guaranteed 401.
  const { data: session, isPending: sessionPending } = useSessionContext();
  const isAuthenticated = !!session?.user;

  useEffect(() => {
    if (!sessionPending && !isAuthenticated) {
      navigate(resolveRoute(authRoutes.routes.login));
    }
  }, [sessionPending, isAuthenticated, navigate]);

  // Fetch current user profile (only once we know a user is signed in)
  const profileRead = authClient.getCurrentUserProfile.useGatedQuery(
    {},
    { enabled: isAuthenticated },
  );
  const profile = readyData(profileRead);
  const loadingProfile = profileRead.state === "loading";

  // Populate form once per profile id - ignores background refetches of the
  // same profile so they can't clobber an in-progress edit.
  const editor = useEditorForm({
    data: profile,
    key: (p) => p.id,
    toForm: (p) => ({ name: p.name, email: p.email }),
    initial: { name: "", email: "" },
  });
  const { name, email } = editor.form;
  const originalName = editor.baseline.name;
  const originalEmail = editor.baseline.email;
  const hasCredentialAccount = profile?.hasCredentialAccount ?? false;
  const setName = (value: string) => editor.patch({ name: value });
  const setEmail = (value: string) => editor.patch({ email: value });

  // Update mutation
  const updateMutation = authClient.updateCurrentUser.useMutation({
    onSuccess: () => {
      setSuccess(true);
      editor.markSaved();
      setTimeout(() => setSuccess(false), 3000);
    },
    onError: (err) => {
      setError(err.message);
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    setLoading(true);

    try {
      const updates: { name?: string; email?: string } = {};
      if (name !== originalName) updates.name = name;
      if (email !== originalEmail && hasCredentialAccount)
        updates.email = email;

      // Only call if there are changes
      if (Object.keys(updates).length > 0) {
        await updateMutation.mutateAsync(updates);
      } else {
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      }
    } catch {
      // Error handled by mutation
    } finally {
      setLoading(false);
    }
  };

  const hasChanges =
    name !== originalName || (hasCredentialAccount && email !== originalEmail);

  const showAccount = useSettingsSectionShown("account");
  const showPassword = useSettingsSectionShown("password");
  const showSignInMethods = useSettingsSectionShown("sign-in-methods");
  const showSessions = useSettingsSectionShown("sessions");
  const showAiAgents = useSettingsSectionShown("ai-agents");
  const showTeams = useSettingsSectionShown("teams");

  // Loading state - also shown while the session resolves (or briefly for a
  // guest before the login redirect above kicks in).
  if (sessionPending || !isAuthenticated || loadingProfile) {
    return (
      <SettingsPageLayout title="Profile">
        <SettingsSection id="account" title="Account">
          <div className="space-y-4">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className={cn(
                  "h-8 rounded bg-muted",
                  !isLowPower && "animate-pulse",
                )}
              />
            ))}
          </div>
        </SettingsSection>
      </SettingsPageLayout>
    );
  }

  return (
    <SettingsPageLayout title="Profile">
      <div className="max-w-3xl space-y-4">
        {showAccount && (
          <SettingsSection
            id="account"
            title="Account"
            description={
              email ? `Signed in as ${email}.` : "Your name and email."
            }
          >
            {profileRead.state === "error" ? (
              // Never an empty, saveable form for a profile that failed to load.
              <QueryErrorState
                error={profileRead.error}
                onRetry={() => void profileRead.refetch()}
                resource="your profile"
              />
            ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center gap-3">
                <span
                  data-avatar
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-inset text-base font-bold text-muted-foreground"
                  aria-hidden
                >
                  {deriveInitial({ name, email })}
                </span>
                <span className="text-sm text-muted-foreground">
                  Your initial is shown where you appear in Checkstack.
                </span>
              </div>
              {error && (
                <Alert variant="error">
                  <AlertIcon>
                    <AlertCircle className="h-4 w-4" />
                  </AlertIcon>
                  <AlertContent>
                    <AlertTitle>Error</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </AlertContent>
                </Alert>
              )}

              {success && (
                <Alert variant="success">
                  <AlertIcon>
                    <CheckCircle className="h-4 w-4" />
                  </AlertIcon>
                  <AlertContent>
                    <AlertTitle>Saved</AlertTitle>
                    <AlertDescription>Your profile is updated.</AlertDescription>
                  </AlertContent>
                </Alert>
              )}

              <div className="space-y-2" id="field-name">
                <Label htmlFor="name">Display name</Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="name"
                    type="text"
                    placeholder="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2" id="field-email">
                <div className="flex items-center gap-2">
                  <Label htmlFor="email">Email</Label>
                  {profile && (
                    <EmailVerifiedPill
                      emailVerified={profile.emailVerified}
                      emailIsPlaceholder={profile.emailIsPlaceholder}
                    />
                  )}
                </div>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="your@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10"
                    disabled={!hasCredentialAccount}
                    required
                  />
                </div>
                {!hasCredentialAccount && (
                  <p className="text-xs text-muted-foreground">
                    Your sign-in provider manages your email address.
                  </p>
                )}
                {profile &&
                  emailVerificationState(profile) === "unverified" && (
                    <p className="text-xs text-muted-foreground">
                      Sign in once with your company login to verify it, or
                      ask an administrator. Changing your email clears the
                      verification.
                    </p>
                  )}
                {profile &&
                  emailVerificationState(profile) === "placeholder" && (
                    <p className="text-xs text-muted-foreground">
                      Your directory has no email address for you, so email
                      notifications cannot reach you.
                    </p>
                  )}
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={loading || !hasChanges}>
                  {loading ? "Saving..." : "Save changes"}
                </Button>
              </div>
            </form>
            )}
          </SettingsSection>
        )}
        {showPassword && (
          <SettingsSection
            id="password"
            title="Password"
            description={
              hasCredentialAccount
                ? "Change the password you sign in with."
                : "You sign in through a provider, so Checkstack holds no password for you."
            }
          >
            {hasCredentialAccount ? (
              <Button variant="secondary" asChild>
                <Link to={resolveRoute(authRoutes.routes.changePassword)}>
                  Change password
                </Link>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                Manage your password with your sign-in provider.
              </p>
            )}
          </SettingsSection>
        )}
        {showSignInMethods && <SignInMethodsCard />}
        {showSessions && (
          <div id="section-sessions" className="scroll-mt-4">
            <MySessionsCard />
          </div>
        )}
        {showAiAgents && (
          <div id="section-ai-agents" className="scroll-mt-4">
            <ConnectAiAgentCard />
          </div>
        )}
        {showTeams && <YourTeamsCard />}
      </div>
    </SettingsPageLayout>
  );
};
