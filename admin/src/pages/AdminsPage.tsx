import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Check,
  ClipboardList,
  LayoutDashboard,
  Shield,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { useToast } from "../lib/toast";
import { useConfirm } from "../lib/confirm";
import { usePermissions } from "../lib/permissions";
import {
  ACTION_LABELS,
  PERMISSION_GROUPS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from "../lib/roles";
import { cn, formatDate, formatRelative } from "../lib/utils";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Label,
  LoadingPage,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";

type Tab = "overview" | "accounts" | "roles" | "activity";

interface AdminRow {
  id: string;
  email: string;
  name: string;
  role: string;
  active: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

interface AuditLogRow {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ip?: string;
  createdAt: number;
}

interface PermissionEntry {
  id: string;
  label: string;
  group: string;
  check: string;
}

interface RbacData {
  roles: string[];
  descriptions: Record<string, string>;
  permissions: Record<string, string[]>;
  catalog: PermissionEntry[];
  matrix: Record<string, Record<string, boolean>>;
}

interface OverviewData {
  total: number;
  active: number;
  inactive: number;
  loggedInRecently: number;
  byRole: Record<string, number>;
  recentActivity: AuditLogRow[];
  admins: AdminRow[];
}

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  accounts: "Accounts",
  roles: "Roles & permissions",
  activity: "Activity logs",
};

const TAB_ICONS: Record<Tab, React.ReactNode> = {
  overview: <LayoutDashboard className="h-4 w-4" />,
  accounts: <Users className="h-4 w-4" />,
  roles: <Shield className="h-4 w-4" />,
  activity: <ClipboardList className="h-4 w-4" />,
};

function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action.replace(/_/g, " ");
}

export function AdminsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(tabParam && TAB_LABELS[tabParam] ? tabParam : "overview");

  const { push } = useToast();
  const { confirm } = useConfirm();
  const { admin: self, can } = usePermissions();
  const isSuper = self?.role === "super_admin";

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [rbac, setRbac] = useState<RbacData | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<AdminRow | null>(null);
  const [resetPwd, setResetPwd] = useState<AdminRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [form, setForm] = useState({ email: "", name: "", role: "viewer", password: "" });
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [actionFilter, setActionFilter] = useState("");
  const [adminFilter, setAdminFilter] = useState("");
  const [logDetail, setLogDetail] = useState<AuditLogRow | null>(null);

  const setTabAndUrl = (next: Tab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  const loadCore = useCallback(() => {
    setLoading(true);
    setError(null);
    void Promise.all([api.adminsOverview(), api.rbac()])
      .then(([ov, rb]) => {
        setOverview(ov as unknown as OverviewData);
        setRbac(rb as unknown as RbacData);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  const loadLogs = useCallback(() => {
    setLogsLoading(true);
    void api
      .activityLogs({
        limit: 200,
        action: actionFilter || undefined,
        adminEmail: adminFilter || undefined,
      })
      .then((data) => {
        setLogs(data.items as AuditLogRow[]);
        setLogTotal(data.total);
      })
      .catch((err) => push("error", err instanceof Error ? err.message : "Failed to load logs"))
      .finally(() => setLogsLoading(false));
  }, [actionFilter, adminFilter, push]);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (tab === "activity" || tab === "overview") loadLogs();
  }, [tab, loadLogs]);

  useEffect(() => {
    if (tabParam && TAB_LABELS[tabParam]) setTab(tabParam);
  }, [tabParam]);

  const admins = overview?.admins ?? [];

  const filteredAdmins = useMemo(() => {
    return admins.filter((a) => {
      if (roleFilter !== "all" && a.role !== roleFilter) return false;
      if (statusFilter === "active" && !a.active) return false;
      if (statusFilter === "inactive" && a.active) return false;
      return true;
    });
  }, [admins, roleFilter, statusFilter]);

  const catalogByGroup = useMemo(() => {
    if (!rbac) return {};
    const map: Record<string, PermissionEntry[]> = {};
    for (const entry of rbac.catalog) {
      map[entry.group] ??= [];
      map[entry.group].push(entry);
    }
    return map;
  }, [rbac]);

  const create = async () => {
    try {
      await api.createAdmin(form);
      push("success", "Administrator created");
      setOpen(false);
      setForm({ email: "", name: "", role: "viewer", password: "" });
      loadCore();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const saveEdit = async () => {
    if (!edit) return;
    try {
      await api.updateAdmin(edit.id, { role: edit.role, active: edit.active, name: edit.name, email: edit.email });
      push("success", "Administrator updated");
      setEdit(null);
      loadCore();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const doResetPassword = async () => {
    if (!resetPwd || !newPassword) return;
    try {
      await api.resetAdminPassword(resetPwd.id, newPassword);
      push("success", "Password reset");
      setResetPwd(null);
      setNewPassword("");
      loadLogs();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const toggleActive = async (row: AdminRow) => {
    const ok = await confirm({
      title: row.active ? "Disable administrator" : "Enable administrator",
      message: `${row.active ? "Disable" : "Enable"} ${row.email}?`,
      variant: row.active ? "danger" : "primary",
    });
    if (!ok) return;
    try {
      await api.updateAdmin(row.id, { active: !row.active });
      push("success", "Updated");
      loadCore();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const adminColumns: Column<AdminRow>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <div>
          <p className="font-medium text-fg">{r.name}</p>
          {r.id === self?.id && <p className="text-xs text-accent">You</p>}
        </div>
      ),
    },
    { key: "email", header: "Email", sortable: true, sortValue: (r) => r.email, render: (r) => r.email },
    {
      key: "role",
      header: "Role",
      render: (r) => <Badge variant="info">{ROLE_LABELS[r.role] ?? r.role}</Badge>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Badge variant={r.active ? "success" : "danger"}>{r.active ? "Active" : "Disabled"}</Badge>
      ),
    },
    {
      key: "created",
      header: "Created",
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => formatDate(r.createdAt),
    },
    {
      key: "login",
      header: "Last login",
      sortable: true,
      sortValue: (r) => r.lastLoginAt ?? 0,
      render: (r) => (r.lastLoginAt ? formatRelative(r.lastLoginAt) : "Never"),
    },
    {
      key: "actions",
      header: "",
      render: (r) =>
        isSuper && r.id !== self?.id ? (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="secondary" onClick={() => setEdit({ ...r })}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResetPwd(r)}>
              Reset pwd
            </Button>
            <Button size="sm" variant={r.active ? "danger" : "secondary"} onClick={() => void toggleActive(r)}>
              {r.active ? "Disable" : "Enable"}
            </Button>
          </div>
        ) : null,
    },
  ];

  const logColumns: Column<AuditLogRow>[] = [
    {
      key: "admin",
      header: "Administrator",
      sortable: true,
      sortValue: (r) => r.adminEmail,
      render: (r) => r.adminEmail,
    },
    {
      key: "action",
      header: "Action",
      sortable: true,
      sortValue: (r) => r.action,
      render: (r) => <Badge variant="info">{actionLabel(r.action)}</Badge>,
    },
    {
      key: "target",
      header: "Target",
      render: (r) => (
        <span className="font-mono text-xs text-muted">
          {r.targetType}/{r.targetId}
        </span>
      ),
    },
    {
      key: "ip",
      header: "IP",
      render: (r) => <span className="font-mono text-xs">{r.ip ?? "—"}</span>,
    },
    {
      key: "when",
      header: "When",
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => formatDate(r.createdAt),
    },
    {
      key: "detail",
      header: "",
      render: (r) => (
        <Button size="sm" variant="ghost" onClick={() => setLogDetail(r)}>
          Details
        </Button>
      ),
    },
  ];

  if (loading && !overview) return <LoadingPage />;

  return (
    <div>
      <PageHeader
        title="Administrator Management"
        description="Roles, permissions (RBAC), activity logs, and administrator accounts"
        action={
          isSuper ? (
            <Button onClick={() => setOpen(true)}>
              <UserCog className="h-4 w-4" />
              Add administrator
            </Button>
          ) : (
            <Badge variant="warning">Super admin required to manage accounts</Badge>
          )
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState message={error} onRetry={loadCore} />
        </div>
      )}

      <div className="mb-6 flex flex-wrap gap-2">
        {(Object.keys(TAB_LABELS) as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTabAndUrl(key)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition",
              tab === key
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-surface-elevated text-muted hover:text-fg"
            )}
          >
            {TAB_ICONS[key]}
            {TAB_LABELS[key]}
          </button>
        ))}
      </div>

      {tab === "overview" && overview && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total administrators" value={String(overview.total)} icon={<Users className="h-4 w-4" />} />
            <StatCard
              label="Active"
              value={String(overview.active)}
              tone="success"
              icon={<UserCog className="h-4 w-4" />}
            />
            <StatCard
              label="Disabled"
              value={String(overview.inactive)}
              tone={overview.inactive > 0 ? "warning" : "default"}
            />
            <StatCard label="Logged in (7 days)" value={String(overview.loggedInRecently)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Role distribution">
              <div className="space-y-3">
                {Object.entries(overview.byRole).map(([role, count]) => (
                  <div key={role} className="flex items-center justify-between rounded-xl border border-border px-4 py-3">
                    <div>
                      <Badge variant="info">{ROLE_LABELS[role] ?? role}</Badge>
                      <p className="mt-1 text-xs text-muted">{ROLE_DESCRIPTIONS[role]}</p>
                    </div>
                    <span className="text-2xl font-bold tabular-nums text-fg">{count}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Recent administrator activity">
              {overview.recentActivity.length === 0 ? (
                <p className="text-sm text-muted">No activity recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {overview.recentActivity.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface-muted/20 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-fg">{actionLabel(log.action)}</p>
                        <p className="text-xs text-muted">
                          {log.adminEmail} · {log.targetType}/{log.targetId}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-subtle">{formatRelative(log.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
              <Button variant="ghost" className="mt-4" onClick={() => setTabAndUrl("activity")}>
                View all activity logs
              </Button>
            </Card>
          </div>

          {!can("*") && self && (
            <Card title="Your access">
              <p className="text-sm text-muted">
                Signed in as <span className="font-semibold text-fg">{self.email}</span> with the{" "}
                <Badge variant="info">{ROLE_LABELS[self.role]}</Badge> role.
              </p>
            </Card>
          )}
        </div>
      )}

      {tab === "accounts" && (
        <Card title="Administrator accounts">
          <div className="mb-4 flex flex-wrap gap-3">
            <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="max-w-[160px]">
              <option value="all">All roles</option>
              {Object.keys(ROLE_LABELS).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="max-w-[160px]">
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="inactive">Disabled only</option>
            </Select>
          </div>
          <DataTable
            data={filteredAdmins}
            columns={adminColumns}
            pageSize={10}
            searchFn={(r, q) =>
              r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.role.includes(q)
            }
            searchPlaceholder="Search administrators…"
          />
        </Card>
      )}

      {tab === "roles" && rbac && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {rbac.roles.map((role) => (
              <Card key={role} title={ROLE_LABELS[role] ?? role}>
                <p className="text-sm text-muted">{rbac.descriptions[role]}</p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {rbac.permissions[role]?.map((p) => (
                    <Badge key={p} variant={p === "*" ? "success" : "default"}>
                      {p}
                    </Badge>
                  ))}
                </div>
                {self?.role === role && (
                  <p className="mt-3 text-xs font-semibold text-accent">Your current role</p>
                )}
              </Card>
            ))}
          </div>

          <Card title="Permission matrix" subtitle="Which capabilities each role has across the platform">
            <div className="admin-table-wrap overflow-x-auto">
              <table className="admin-table min-w-[720px]">
                <thead>
                  <tr>
                    <th className="text-left">Permission</th>
                    {rbac.roles.map((role) => (
                      <th key={role} className="text-center">
                        {ROLE_LABELS[role]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_GROUPS.map((group) => (
                    <Fragment key={group}>
                      <tr>
                        <td
                          colSpan={rbac.roles.length + 1}
                          className="bg-surface-muted/40 text-xs font-bold uppercase tracking-wide text-muted"
                        >
                          {group}
                        </td>
                      </tr>
                      {(catalogByGroup[group] ?? []).map((entry) => (
                        <tr key={entry.id}>
                          <td className="text-sm text-fg">{entry.label}</td>
                          {rbac.roles.map((role) => {
                            const allowed = rbac.matrix[role]?.[entry.id];
                            return (
                              <td key={role} className="text-center">
                                {allowed ? (
                                  <Check className="mx-auto h-4 w-4 text-primary" />
                                ) : (
                                  <X className="mx-auto h-4 w-4 text-muted/40" />
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === "activity" && (
        <Card title="Administrator activity logs">
          <div className="mb-4 flex flex-wrap gap-3">
            <Input
              placeholder="Filter by action…"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="max-w-xs"
            />
            <Input
              placeholder="Filter by admin email…"
              value={adminFilter}
              onChange={(e) => setAdminFilter(e.target.value)}
              className="max-w-xs"
            />
            <Button variant="secondary" onClick={loadLogs}>
              Apply filters
            </Button>
          </div>
          <p className="mb-3 text-xs text-muted">{logTotal} matching entries</p>
          <DataTable
            data={logs}
            columns={logColumns}
            loading={logsLoading}
            searchFn={(r, q) =>
              r.adminEmail.toLowerCase().includes(q) ||
              r.action.includes(q) ||
              r.targetId.includes(q) ||
              (r.ip ?? "").includes(q)
            }
            searchPlaceholder="Search logs…"
            pageSize={15}
            emptyTitle="No activity logs"
          />
        </Card>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New administrator"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void create()}>Create</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <Label>Email</Label>
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <Label>Role</Label>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {Object.keys(ROLE_LABELS).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Password</Label>
            <Input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(edit)}
        onClose={() => setEdit(null)}
        title="Edit administrator"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={() => void saveEdit()}>Save</Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <div>
              <Label>Name</Label>
              <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </div>
            <div>
              <Label>Email</Label>
              <Input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
            </div>
            <div>
              <Label>Role</Label>
              <Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                {Object.keys(ROLE_LABELS).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(resetPwd)}
        onClose={() => {
          setResetPwd(null);
          setNewPassword("");
        }}
        title="Reset password"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setResetPwd(null);
                setNewPassword("");
              }}
            >
              Cancel
            </Button>
            <Button onClick={() => void doResetPassword()}>Reset password</Button>
          </>
        }
      >
        {resetPwd && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              Set a new password for <span className="font-semibold text-fg">{resetPwd.email}</span>
            </p>
            <div>
              <Label>New password</Label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 6 characters"
              />
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(logDetail)} onClose={() => setLogDetail(null)} title="Activity detail">
        {logDetail && (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase text-muted">Action</dt>
              <dd className="mt-1 font-medium text-fg">{actionLabel(logDetail.action)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-muted">Administrator</dt>
              <dd className="mt-1 text-fg">{logDetail.adminEmail}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-muted">Target</dt>
              <dd className="mt-1 font-mono text-xs">
                {logDetail.targetType}/{logDetail.targetId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-muted">Time</dt>
              <dd className="mt-1 text-fg">{formatDate(logDetail.createdAt)}</dd>
            </div>
            {logDetail.ip && (
              <div>
                <dt className="text-xs font-semibold uppercase text-muted">IP address</dt>
                <dd className="mt-1 font-mono text-xs">{logDetail.ip}</dd>
              </div>
            )}
            {logDetail.metadata && Object.keys(logDetail.metadata).length > 0 && (
              <div>
                <dt className="text-xs font-semibold uppercase text-muted">Metadata</dt>
                <dd className="mt-1">
                  <pre className="overflow-x-auto rounded-xl border border-border bg-surface-muted/30 p-3 text-xs">
                    {JSON.stringify(logDetail.metadata, null, 2)}
                  </pre>
                </dd>
              </div>
            )}
          </dl>
        )}
      </Modal>
    </div>
  );
}
