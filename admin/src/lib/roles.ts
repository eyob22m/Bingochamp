export const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Admin",
  finance: "Finance",
  moderator: "Moderator",
  viewer: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<string, string> = {
  super_admin: "Full platform access — all modules, settings, and administrator management",
  finance: "Wallet approvals, ledger, analytics, and read-only player profiles",
  moderator: "Games, rooms, player moderation, and live monitoring",
  viewer: "Read-only access to dashboard sections (no write actions)",
};

export const ROLE_PERMISSIONS_DOC: Record<string, string> = ROLE_DESCRIPTIONS;

export interface PermissionCatalogEntry {
  id: string;
  label: string;
  group: string;
  check: string;
}

export const PERMISSION_GROUPS = ["General", "Administration", "Operations", "Games", "Users", "Finance"] as const;

export function roleHasPermission(granted: string[], check: string): boolean {
  if (granted.includes("*")) return true;
  if (granted.includes(check)) return true;
  const [group, action] = check.split(".");
  if (granted.includes(`${group}.*`)) return true;
  if (granted.includes("*.read") && action === "read") return true;
  return false;
}

export const ACTION_LABELS: Record<string, string> = {
  admin_login: "Signed in",
  create_admin: "Created administrator",
  update_admin: "Updated administrator",
  reset_admin_password: "Reset password",
  change_credentials: "Changed login credentials",
  test_email: "Sent test email",
  update_settings: "Updated settings",
  create_room: "Created room",
  update_room: "Updated room",
  force_phase: "Forced game phase",
  schedule_lobby: "Scheduled lobby",
  stop_room: "Stopped room",
  suspend_user: "Suspended player",
  reactivate_user: "Reactivated player",
  adjust_balance: "Adjusted balance",
  approve_deposit: "Approved deposit",
  reject_deposit: "Rejected deposit",
  approve_withdrawal: "Approved withdrawal",
  reject_withdrawal: "Rejected withdrawal",
};
