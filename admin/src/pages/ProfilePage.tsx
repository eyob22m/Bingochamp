import { useEffect, useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { usePermissions } from "../lib/permissions";
import { ChangeCredentialsForm } from "../components/ChangeCredentialsForm";
import { Badge, Button, Card, PageHeader } from "../components/ui";
import { ROLE_LABELS } from "../lib/roles";
import { isNativeApp } from "../lib/apiBase";
import { useToast } from "../lib/toast";
import {
  fetchRemoteApkInfo,
  getLocalAppVersion,
  isUpdateAvailable,
  openAppUpdate,
  type RemoteApkInfo,
} from "../lib/mobileApk";

export function ProfilePage() {
  const { admin, permissions, refresh } = usePermissions();
  const { push } = useToast();
  const isMobileApp = isNativeApp();
  const local = getLocalAppVersion();
  const [remote, setRemote] = useState<RemoteApkInfo | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    void fetchRemoteApkInfo().then(setRemote).catch(() => setRemote(null));
  }, []);

  if (!admin) return null;

  const updateAvailable = isUpdateAvailable(remote);

  const handleUpdate = async () => {
    setUpdating(true);
    try {
      const result = await openAppUpdate();
      push(
        "success",
        isMobileApp
          ? `Opening APK v${result.remote?.versionName ?? "latest"} — install when prompted`
          : "APK download started"
      );
      const info = await fetchRemoteApkInfo();
      setRemote(info);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Update failed");
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div>
      <PageHeader title="Profile" description="Your administrator account" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted">Name</dt>
              <dd className="font-semibold">{admin.name}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted">Email</dt>
              <dd className="font-semibold">{admin.email}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted">Role</dt>
              <dd>
                <Badge variant="info">{ROLE_LABELS[admin.role] ?? admin.role}</Badge>
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Status</dt>
              <dd>
                <Badge variant={admin.active !== false ? "success" : "danger"}>
                  {admin.active !== false ? "Active" : "Disabled"}
                </Badge>
              </dd>
            </div>
          </dl>
        </Card>
        <Card title="Permissions" subtitle="Effective access for your role">
          <div className="flex flex-wrap gap-2">
            {permissions.map((p) => (
              <Badge key={p} variant="default">
                {p}
              </Badge>
            ))}
          </div>
        </Card>

        <Card
          title="App update"
          subtitle={
            isMobileApp
              ? "Install the latest admin APK from the server"
              : "Download the Android admin app"
          }
          className="lg:col-span-2"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <p className="font-semibold text-heading">
                Installed: v{local.versionName}{" "}
                <span className="font-normal text-muted">(build {local.versionCode})</span>
              </p>
              <p className="mt-1 text-muted">
                {remote?.ready
                  ? `Server: v${remote.versionName} (build ${remote.versionCode})`
                  : "Server package not available yet"}
                {updateAvailable ? " — update available" : remote?.ready ? " — up to date" : ""}
              </p>
            </div>
            <Button
              onClick={() => void handleUpdate()}
              disabled={!remote?.ready || updating}
              className="shrink-0"
            >
              {updating ? (
                <Smartphone className="h-4 w-4 animate-pulse" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {isMobileApp
                ? updateAvailable
                  ? "Update app"
                  : "Reinstall / check update"
                : "Download APK"}
            </Button>
          </div>
        </Card>

        <Card
          title="Login credentials"
          subtitle="Change the email and password you use to sign in"
          className="lg:col-span-2"
        >
          <ChangeCredentialsForm admin={admin} onUpdated={() => void refresh()} />
        </Card>
      </div>
    </div>
  );
}
