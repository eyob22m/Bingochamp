import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { getToken, setSession, type AdminUser } from "../lib/auth";
import { Button, Input, Label } from "./ui";

interface ChangeCredentialsFormProps {
  admin: AdminUser;
  onUpdated?: (admin: AdminUser) => void;
}

export function ChangeCredentialsForm({ admin, onUpdated }: ChangeCredentialsFormProps) {
  const [email, setEmail] = useState(admin.email);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    setEmail(admin.email);
  }, [admin.email]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    const emailChanging = email.trim().toLowerCase() !== admin.email.toLowerCase();
    const passwordChanging = Boolean(newPassword);

    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }
    if (!emailChanging && !passwordChanging) {
      setError("Change your email or enter a new password.");
      return;
    }
    if (passwordChanging && newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (passwordChanging && newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const { admin: updated } = await api.changeCredentials({
        currentPassword,
        ...(emailChanging ? { email: email.trim() } : {}),
        ...(passwordChanging ? { newPassword } : {}),
      });
      const token = getToken();
      if (token) setSession(token, updated);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Login credentials updated.");
      onUpdated?.(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <div>
        <Label>Login email</Label>
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          required
        />
        <p className="mt-1 text-xs text-muted">
          This email is used to sign in. When you change it, notification emails update automatically if they matched your old address.
        </p>
      </div>
      <div>
        <Label>Current password</Label>
        <Input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </div>
      <div>
        <Label>New password</Label>
        <Input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="Leave blank to keep current password"
        />
      </div>
      <div>
        <Label>Confirm new password</Label>
        <Input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="Repeat new password"
        />
      </div>

      {error && <p className="text-sm text-error">{error}</p>}
      {success && <p className="text-sm text-success">{success}</p>}

      <Button type="submit" loading={loading}>
        Save login credentials
      </Button>
    </form>
  );
}
