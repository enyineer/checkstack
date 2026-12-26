import React, { useState } from "react";
import { Link } from "react-router";
import { CircleCheck, Key } from "lucide-react";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  Checkbox,
  FormRow,
  Label,
  PageLayout,
  SettingsSection,
  useFormErrors,
} from "@checkstack/ui";
import { getAuthClientLazy } from "../lib/auth-client";
import { AuthFailure } from "./AuthLandingCard";
import { NewPasswordFields, useNewPassword } from "./NewPasswordFields";
import { PasswordField } from "./PasswordField";
import { changePasswordFailureText, isWrongCurrentPassword } from "./auth-failure.logic";

/** Settings > Personal > Profile > Password: a normal settings page. */
export const ChangePasswordPage = () => {
  const [currentPassword, setCurrentPassword] = useState("");
  const newPassword = useNewPassword({
    id: "newPassword",
    confirmId: "confirmPassword",
  });
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [currentError, setCurrentError] = useState<string>();
  const [success, setSuccess] = useState(false);
  const authClient = getAuthClientLazy();

  const formErrors = useFormErrors();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    setCurrentError(undefined);
    if (!newPassword.check()) return;
    setLoading(true);
    const fail = (failure: unknown) => {
      if (isWrongCurrentPassword({ error: failure })) {
        setCurrentError("This is not your current password.");
        document.querySelector<HTMLElement>("#currentPassword")?.focus();
        return;
      }
      setError(changePasswordFailureText({ error: failure }));
    };
    try {
      const response = await authClient.changePassword({
        currentPassword,
        newPassword: newPassword.password,
        revokeOtherSessions,
      });
      if (response.error) {
        fail(response.error);
        return;
      }
      setCurrentPassword("");
      newPassword.reset();
      setSuccess(true);
    } catch (error_) {
      fail(error_);
    } finally {
      setLoading(false);
    }
  };

  const profilePath = resolveRoute(authRoutes.routes.profile);
  const currentFieldError = formErrors.errorOf("currentPassword") ?? currentError;

  return (
    <PageLayout
      title="Change password"
      subtitle="The password you sign in to Checkstack with."
      maxWidth="4xl"
      loadingKind="form"
    >
      <SettingsSection id="change-password">
        {success ? (
          <div className="space-y-4">
            <Alert tone="success">
              <AlertIcon>
                <CircleCheck className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Password changed</AlertTitle>
                <AlertDescription>
                  Use the new password from now on.
                  {revokeOtherSessions && " Your other sessions were signed out."}
                </AlertDescription>
              </AlertContent>
            </Alert>
            <div className="flex justify-end">
              <Button asChild>
                <Link to={profilePath}>Back to profile</Link>
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="grid max-w-md gap-4"
            onSubmitCapture={newPassword.attempt}
            {...formErrors.formProps({ onSubmit: (e) => void handleSubmit(e) })}
          >
            {error && <AuthFailure>{error}</AuthFailure>}
            <FormRow
              label="Current password"
              htmlFor="currentPassword"
              error={currentFieldError}
              errorId="currentPassword-error"
            >
              <PasswordField
                leadingIcon={<Key />}
                id="currentPassword"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setCurrentError(undefined);
                }}
                aria-invalid={currentFieldError ? true : undefined}
                aria-describedby={currentFieldError ? "currentPassword-error" : undefined}
                required
              />
            </FormRow>
            <NewPasswordFields
              field={newPassword}
              label="New password"
              confirmLabel="Confirm new password"
              errorOf={formErrors.errorOf}
            />
            <div className="flex items-center gap-2">
              <Checkbox
                id="revokeOtherSessions"
                checked={revokeOtherSessions}
                onCheckedChange={(checked) =>
                  setRevokeOtherSessions(checked === true)
                }
              />
              <Label htmlFor="revokeOtherSessions" className="text-sm font-normal">
                Sign out of all other sessions
              </Label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" asChild>
                <Link to={profilePath}>Cancel</Link>
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? "Changing..." : "Change password"}
              </Button>
            </div>
          </form>
        )}
      </SettingsSection>
    </PageLayout>
  );
};
