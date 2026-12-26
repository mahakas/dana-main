"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { DateField } from "@/components/ui/DateField";
import { Table, Td, Th } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, encodeHeaderValue } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber, formatToman } from "@/lib/format";
import { useMessages, useLocale } from "@/lib/locale-context";
import { useHydrated } from "@/lib/use-hydrated";
import type {
  AdminFamilyLink,
  AdminMember,
  AdminOrder,
  AdminPlan,
  AdminRole,
  AdminRoleRequest,
  AdminSetting,
  AdminTeamMember,
  Coupon,
  FeatureFlag,
  Paged,
  Payment,
  PaymentStatus,
  Refund,
  RefundStatus,
  Role,
  User,
  UserStatus,
  WeeklyDigestRunSummary,
} from "@/lib/types";
import { ADMIN_ROLES, PAYMENT_STATUSES, LoadMore, draftFromPlan, limitNumber, paymentStatusTone, refundStatusTone, userStatusTone } from "./shared";
import type { PlanDraft } from "./shared";

interface UserDraft {
  name: string;
  phone: string;
  email: string;
  role: Role;
  grade: string;
  birthDate: string;
  parentEmail: string;
  avatar: "" | "female" | "male";
}

type UserConfirmAction = "suspend" | "unsuspend" | "delete" | "restore" | "revoke";

export function UsersPanel() {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const { toast } = useToast();
  const [items, setItems] = useState<User[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ user: User; action: UserConfirmAction } | null>(null);
  const [editing, setEditing] = useState<User | null>(null);
  const [draft, setDraft] = useState<UserDraft | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  function requireReason(): string | null {
    const value = reason.trim();
    if (value.length < 5) {
      setActionError(m.admin.reasonRequired);
      return null;
    }
    setActionError(null);
    return value;
  }

  function patchDraft(patch: Partial<UserDraft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function closeEditor() {
    setEditing(null);
    setDraft(null);
  }

  function openConfirm(user: User, action: UserConfirmAction) {
    closeEditor();
    setActionError(null);
    setConfirm({ user, action });
  }

  async function openEditor(user: User) {
    setConfirm(null);
    setActionError(null);
    setLoadingDetailId(user.id);
    try {
      const detail = await apiFetch<User>(`/admin/users/${user.id}`);
      setEditing(detail);
      setDraft({
        name: detail.name ?? "",
        phone: detail.phone ?? "",
        email: detail.email ?? "",
        role: detail.role,
        grade: detail.grade ?? "",
        birthDate: detail.birthDate ?? "",
        parentEmail: detail.parentEmail ?? "",
        avatar: detail.avatar ?? "",
      });
    } catch (detailError) {
      setActionError(errorMessage(detailError, m.admin.userActionError));
    } finally {
      setLoadingDetailId(null);
    }
  }

  async function load(reset: boolean) {
    if (reset) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (appliedQuery.trim()) params.set("q", appliedQuery.trim());
      if (status) params.set("status", status);
      if (!reset && cursor) params.set("cursor", cursor);
      const page = await apiFetch<Paged<User>>(`/admin/users?${params.toString()}`);
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.errorUsers));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    void load(true);
    // با تغییر جستجو یا وضعیت دوباره لود می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedQuery, status]);

  async function act(user: User, action: UserConfirmAction) {
    const reasonValue = requireReason();
    if (!reasonValue) return;
    setBusyId(user.id);
    setActionError(null);
    try {
      const headers = { "X-Admin-Reason": encodeHeaderValue(reasonValue) };
      if (action === "suspend") {
        await apiFetch<void>(`/admin/users/${user.id}/suspend`, {
          method: "POST",
          headers,
          body: { reason: reasonValue, kind: "temporary" },
        });
        toast(m.admin.userSuspended, "success");
      } else if (action === "unsuspend") {
        await apiFetch<void>(`/admin/users/${user.id}/unsuspend`, {
          method: "POST",
          headers,
          body: { reason: reasonValue },
        });
        toast(m.admin.userUnsuspended, "success");
      } else if (action === "delete") {
        await apiFetch<void>(`/admin/users/${user.id}`, {
          method: "DELETE",
          headers,
          body: { reason: reasonValue },
        });
        toast(m.admin.userDeleted, "success");
      } else if (action === "restore") {
        await apiFetch<void>(`/admin/users/${user.id}/restore`, {
          method: "POST",
          headers,
          body: { reason: reasonValue },
        });
        toast(m.admin.userRestored, "success");
      } else {
        const result = await apiFetch<{ revoked: number }>(`/admin/users/${user.id}/revoke-sessions`, {
          method: "POST",
          headers,
          body: { reason: reasonValue },
        });
        toast(m.admin.userSessionsRevoked.replace("{count}", formatNumber(result.revoked, locale)), "success");
      }
      setReason("");
      setConfirm(null);
      if ((action === "delete" || action === "restore") && editing?.id === user.id) closeEditor();
      await load(true);
    } catch (actionFailure) {
      setActionError(errorMessage(actionFailure, m.admin.userActionError));
    } finally {
      setBusyId(null);
    }
  }

  async function saveUser() {
    if (!editing || !draft) return;
    if (!draft.name.trim()) {
      setActionError(m.admin.nameRequired);
      return;
    }
    const reasonValue = requireReason();
    if (!reasonValue) return;
    setBusyId(editing.id);
    setActionError(null);
    try {
      const payload: Record<string, unknown> = {
        name: draft.name.trim(),
        phone: draft.phone.trim(),
        email: draft.email.trim() || null,
        grade: draft.grade.trim() || null,
        birthDate: draft.birthDate || null,
        parentEmail: draft.parentEmail.trim() || null,
        avatar: draft.avatar || null,
        reason: reasonValue,
      };
      if (draft.role !== "admin") payload.role = draft.role;
      await apiFetch<User>(`/admin/users/${editing.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reasonValue) },
        body: payload,
      });
      toast(m.admin.userUpdated, "success");
      setReason("");
      closeEditor();
      await load(true);
    } catch (saveError) {
      setActionError(errorMessage(saveError, m.admin.userUpdateError));
    } finally {
      setBusyId(null);
    }
  }

  function confirmTitle(action: UserConfirmAction): string {
    const labels: Record<UserConfirmAction, string> = {
      suspend: m.admin.suspendUser,
      unsuspend: m.admin.unsuspendUser,
      delete: m.admin.deleteUser,
      restore: m.admin.restoreUser,
      revoke: m.admin.revokeSessions,
    };
    return labels[action];
  }

  function confirmDescription(action: UserConfirmAction, user: User): string {
    const name = user.name ?? user.phone ?? user.id;
    const templates: Record<UserConfirmAction, string> = {
      suspend: m.admin.suspendUserConfirm,
      unsuspend: m.admin.unsuspendUserConfirm,
      delete: m.admin.deleteUserConfirm,
      restore: m.admin.restoreUserConfirm,
      revoke: m.admin.revokeSessionsConfirm,
    };
    return templates[action].replace("{name}", name);
  }

  const selectClass =
    "h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm text-text transition-all duration-200 hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

  return (
    <div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setAppliedQuery(query);
        }}
      >
        <div className="min-w-48 flex-1">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={m.admin.searchUsers}
            aria-label={m.admin.searchUsers}
            className="h-9 text-xs"
          />
        </div>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as UserStatus | "")}
          aria-label={m.admin.statusCol}
          className="h-9 rounded-[10px] border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-none"
        >
          <option value="">{m.admin.filterAll}</option>
          <option value="active">{m.labels.userStatus.active}</option>
          <option value="suspended">{m.labels.userStatus.suspended}</option>
          <option value="deleted">{m.labels.userStatus.deleted}</option>
        </select>
        <Button type="submit" size="sm" variant="secondary" disabled={!hydrated}>
          {m.admin.search}
        </Button>
      </form>

      {actionError ? (
        <Alert tone="error" className="mt-3">
          {actionError}
        </Alert>
      ) : null}

      {confirm ? (
        <Card className={cn("mt-4", confirm.action === "delete" && "border-danger/40")}>
          <CardTitle>{confirmTitle(confirm.action)}</CardTitle>
          <CardDescription>{confirmDescription(confirm.action, confirm.user)}</CardDescription>
          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
            <Input
              label={m.admin.reasonLabel}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={m.admin.flagReasonPlaceholder}
              maxLength={500}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant={confirm.action === "delete" ? "danger" : "primary"}
                loading={busyId === confirm.user.id}
                onClick={() => void act(confirm.user, confirm.action)}
              >
                {m.common.confirm}
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                {m.common.cancel}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {editing && draft ? (
        <Card className="mt-4 border-primary/30">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>{m.admin.editUserTitle}</CardTitle>
              <CardDescription>
                {editing.name ?? "—"} · <bdi dir="ltr">{editing.phone ?? "—"}</bdi>
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={closeEditor}>
              {m.common.close}
            </Button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Input label={m.admin.nameLabel} value={draft.name} onChange={(event) => patchDraft({ name: event.target.value })} maxLength={80} />
            <Input
              label={m.admin.phoneCol}
              dir="ltr"
              value={draft.phone}
              onChange={(event) => patchDraft({ phone: event.target.value })}
              maxLength={30}
            />
            <Input
              label={m.admin.emailLabel}
              dir="ltr"
              type="email"
              value={draft.email}
              onChange={(event) => patchDraft({ email: event.target.value })}
              maxLength={200}
            />
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-text">{m.admin.roleCol}</span>
              <select
                className={selectClass}
                value={draft.role}
                onChange={(event) => patchDraft({ role: event.target.value as Role })}
              >
                {draft.role === "admin" ? (
                  <option value="admin" disabled>
                    {m.labels.roles.admin}
                  </option>
                ) : null}
                <option value="student">{m.labels.roles.student}</option>
                <option value="parent">{m.labels.roles.parent}</option>
                <option value="teacher">{m.labels.roles.teacher}</option>
              </select>
            </label>
            <Input
              label={m.admin.gradeLabel}
              value={draft.grade}
              onChange={(event) => patchDraft({ grade: event.target.value })}
              maxLength={40}
            />
            <DateField
              label={m.admin.birthDateLabel}
              value={draft.birthDate}
              onChange={(iso) => patchDraft({ birthDate: iso })}
              locale={locale}
            />
            <Input
              label={m.admin.parentEmailLabel}
              dir="ltr"
              type="email"
              value={draft.parentEmail}
              onChange={(event) => patchDraft({ parentEmail: event.target.value })}
              maxLength={200}
            />
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-text">{m.admin.avatarLabel}</span>
              <select
                className={selectClass}
                value={draft.avatar}
                onChange={(event) => patchDraft({ avatar: event.target.value as UserDraft["avatar"] })}
              >
                <option value="">{m.admin.avatarNone}</option>
                <option value="female">{m.profile.avatarFemale}</option>
                <option value="male">{m.profile.avatarMale}</option>
              </select>
            </label>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
            <Input
              label={m.admin.reasonLabel}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={m.admin.flagReasonPlaceholder}
              maxLength={500}
            />
            <div className="flex flex-wrap gap-2">
              <Button loading={busyId === editing.id} onClick={() => void saveUser()}>
                {m.admin.saveUser}
              </Button>
              <Button variant="ghost" onClick={closeEditor}>
                {m.common.cancel}
              </Button>
              <Button variant="secondary" onClick={() => openConfirm(editing, "revoke")}>
                {m.admin.revokeSessions}
              </Button>
            </div>
          </div>
          <p className="mt-3 text-xs leading-6 text-text-muted">{m.admin.editUserHint}</p>
        </Card>
      ) : null}

      <div className="mt-3">
        {loading ? (
          <Card>
            <SkeletonRows rows={5} />
          </Card>
        ) : error ? (
          <Alert
            tone="error"
            action={
              <Button size="sm" variant="ghost" onClick={() => void load(true)}>
                {m.common.retry}
              </Button>
            }
          >
            {error}
          </Alert>
        ) : items.length === 0 ? (
          <EmptyState icon="user" title={appliedQuery || status ? m.admin.emptyFilteredUsers : m.admin.emptyUsers} />
        ) : (
          <>
            <Table caption={m.admin.usersTitle}>
              <thead>
                <tr>
                  <Th>{m.admin.userCol}</Th>
                  <Th>{m.admin.phoneCol}</Th>
                  <Th>{m.admin.roleCol}</Th>
                  <Th>{m.admin.statusCol}</Th>
                  <Th>{m.admin.planCol}</Th>
                  <Th>{m.admin.joinedCol}</Th>
                  <Th>{m.admin.actions}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((user) => (
                  <tr key={user.id}>
                    <Td>
                      <p className="font-bold text-text">{user.name ?? "—"}</p>
                      <p dir="ltr" className="text-xs text-text-muted">
                        {user.email ?? "—"}
                      </p>
                    </Td>
                    <Td>
                      <bdi dir="ltr" className="font-mono text-xs">
                        {user.phone ?? "—"}
                      </bdi>
                    </Td>
                    <Td className="text-xs">{m.labels.roles[user.role]}</Td>
                    <Td>
                      <Badge tone={userStatusTone[user.status]}>{m.labels.userStatus[user.status]}</Badge>
                    </Td>
                    <Td className="text-xs">{user.plan ?? "—"}</Td>
                    <Td className="text-xs text-text-muted">{formatDate(user.createdAt, locale)}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={loadingDetailId === user.id}
                          onClick={() => void openEditor(user)}
                        >
                          <Icon name="edit" size={14} />
                          {m.admin.editUser}
                        </Button>
                        {user.status === "deleted" ? (
                          <Button size="sm" variant="soft" onClick={() => openConfirm(user, "restore")}>
                            {m.admin.restoreUser}
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant={user.status === "suspended" ? "secondary" : "ghost"}
                              onClick={() => openConfirm(user, user.status === "suspended" ? "unsuspend" : "suspend")}
                            >
                              {user.status === "suspended" ? m.admin.unsuspendUser : m.admin.suspendUser}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => openConfirm(user, "delete")}>
                              {m.admin.deleteUser}
                            </Button>
                          </>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <LoadMore hasMore={Boolean(cursor)} loading={loadingMore} onClick={() => void load(false)} />
          </>
        )}
      </div>
    </div>
  );
}


type RoleRequestStatus = "pending" | "approved" | "rejected";

interface RoleRequestCounts {
  pending: number;
  approved: number;
  rejected: number;
}

export function RoleRequestsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminRoleRequest[]>([]);
  const [counts, setCounts] = useState<RoleRequestCounts>({ pending: 0, approved: 0, rejected: 0 });
  const [status, setStatus] = useState<RoleRequestStatus | "">("pending");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ request: AdminRoleRequest; decision: "approve" | "reject" } | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const statusLabel: Record<string, string> = {
    pending: m.admin.roleFilterPending,
    approved: m.admin.roleFilterApproved,
    rejected: m.admin.roleFilterRejected,
  };

  const statusTone: Record<string, BadgeTone> = {
    pending: "warning",
    approved: "success",
    rejected: "danger",
  };

  function roleLabel(role: string): string {
    return m.labels.roles[role as Role] ?? role;
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (appliedQuery.trim()) params.set("q", appliedQuery.trim());
      const search = params.toString();
      const result = await apiFetch<{ items: AdminRoleRequest[]; counts: RoleRequestCounts }>(
        `/admin/role-requests${search ? `?${search}` : ""}`,
      );
      setItems(result.items);
      setCounts(result.counts);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.roleError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // با تغییر فیلتر یا جست‌وجو دوباره بارگذاری می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, appliedQuery]);

  function startReview(request: AdminRoleRequest, decision: "approve" | "reject") {
    setConfirm({ request, decision });
    setReason("");
    setError(null);
  }

  async function review() {
    if (!confirm) return;
    const reasonValue = reason.trim();
    if (reasonValue.length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setBusyId(confirm.request.id);
    setError(null);
    try {
      await apiFetch(`/admin/role-requests/${confirm.request.id}/${confirm.decision}`, {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reasonValue) },
        body: { reason: reasonValue },
      });
      toast(m.admin.roleDone, "success");
      setConfirm(null);
      setReason("");
      await load();
    } catch (reviewError) {
      setError(errorMessage(reviewError, m.admin.roleError));
    } finally {
      setBusyId(null);
    }
  }

  const filters: Array<{ value: RoleRequestStatus | ""; label: string; total: number }> = [
    { value: "", label: m.admin.roleFilterAll, total: counts.pending + counts.approved + counts.rejected },
    { value: "pending", label: m.admin.roleFilterPending, total: counts.pending },
    { value: "approved", label: m.admin.roleFilterApproved, total: counts.approved },
    { value: "rejected", label: m.admin.roleFilterRejected, total: counts.rejected },
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{m.admin.roleRequestsTitle}</CardTitle>
          <CardDescription>{m.admin.roleRequestsHint}</CardDescription>
        </div>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}>
          <Icon name="refresh" size={14} />
          {m.admin.auditRefresh}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={m.admin.roleRequestsTitle}>
        {filters.map((filter) => (
          <button
            key={filter.value || "all"}
            type="button"
            aria-pressed={status === filter.value}
            onClick={() => {
              setStatus(filter.value);
              setConfirm(null);
            }}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs transition-colors",
              status === filter.value
                ? "bg-primary-soft font-bold text-text"
                : "text-text-muted hover:bg-muted hover:text-text",
            )}
          >
            {filter.label} ({formatNumber(filter.total, locale)})
          </button>
        ))}
      </div>

      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setAppliedQuery(query);
        }}
      >
        <div className="min-w-48 flex-1">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={m.admin.roleSearchPlaceholder}
            aria-label={m.admin.roleSearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
        <Button type="submit" size="sm" variant="secondary">
          {m.admin.search}
        </Button>
      </form>

      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {loading ? (
        <p role="status" className="mt-4 text-sm text-text-muted">
          {m.common.loading}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">{m.admin.roleEmpty}</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {items.map((request) => {
            const name = request.userName ?? request.userPhone ?? request.userId;
            const isConfirming = confirm?.request.id === request.id;
            return (
              <li key={request.id} className="rounded-md border border-border px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-text">{name}</p>
                      <Badge tone={statusTone[request.status] ?? "neutral"}>
                        {statusLabel[request.status] ?? request.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-text-muted" dir="ltr">
                      {request.userPhone ?? "—"} · {request.userEmail ?? "—"}
                    </p>
                    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-text">
                      <span className="text-text-muted">{m.admin.roleCurrentRole}:</span>
                      <b>{roleLabel(request.userRole)}</b>
                      <Icon name="arrow" size={12} />
                      <span className="text-text-muted">{m.admin.roleRequestedRole}:</span>
                      <b>{roleLabel(request.role)}</b>
                    </p>
                    {request.note ? (
                      <p className="mt-2 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs text-text">
                        <span className="text-text-muted">{m.admin.roleNoteLabel}: </span>
                        {request.note}
                      </p>
                    ) : null}
                    <p className="mt-2 text-[11px] text-text-muted">
                      {m.admin.roleRequestedAt}: {formatDate(request.createdAt, locale)}
                    </p>
                    {request.status !== "pending" ? (
                      <p className="mt-1 text-[11px] text-text-muted">
                        {m.admin.roleReviewedBy}: {request.reviewerName ?? "—"}
                        {request.reviewedAt ? ` · ${m.admin.roleReviewedAt}: ${formatDate(request.reviewedAt, locale)}` : ""}
                        {request.reviewNote ? ` · ${m.admin.roleReviewNote}: ${request.reviewNote}` : ""}
                      </p>
                    ) : null}
                  </div>
                  {request.status === "pending" && !isConfirming ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => startReview(request, "approve")}>
                        {m.admin.roleApprove}
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => startReview(request, "reject")}>
                        {m.admin.roleReject}
                      </Button>
                    </div>
                  ) : null}
                </div>
                {isConfirming && confirm ? (
                  <div className="mt-3 rounded-md border border-border bg-surface-2/50 p-3">
                    <p className="text-xs font-semibold text-text">
                      {confirm.decision === "approve"
                        ? m.admin.roleConfirmApprove
                            .replace("{name}", name)
                            .replace("{from}", roleLabel(request.userRole))
                            .replace("{to}", roleLabel(request.role))
                        : m.admin.roleConfirmReject.replace("{name}", name).replace("{to}", roleLabel(request.role))}
                    </p>
                    <div className="mt-2 grid gap-2 md:grid-cols-[1fr_auto] md:items-end">
                      <Input
                        label={m.admin.reasonLabel}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder={m.admin.roleReasonPlaceholder}
                        maxLength={500}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant={confirm.decision === "reject" ? "danger" : "primary"}
                          loading={busyId === request.id}
                          onClick={() => void review()}
                        >
                          {m.common.confirm}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                          {m.common.cancel}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}


interface FamilyLinkCounts {
  active: number;
  revoked: number;
}

type FamilyConfirm = { kind: "revoke"; link: AdminFamilyLink } | { kind: "digest" } | null;

export function FamilyLinksPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminFamilyLink[]>([]);
  const [counts, setCounts] = useState<FamilyLinkCounts>({ active: 0, revoked: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | "active" | "revoked">("");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState<FamilyConfirm>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [runningDigest, setRunningDigest] = useState(false);
  const [digestResult, setDigestResult] = useState<WeeklyDigestRunSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function requireReason(): string | null {
    const value = reason.trim();
    if (value.length < 5) {
      setError(m.admin.reasonRequired);
      return null;
    }
    setError(null);
    return value;
  }

  async function load(reset = true) {
    if (reset) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (status) params.set("status", status);
      if (appliedQuery.trim()) params.set("q", appliedQuery.trim());
      if (!reset && cursor) params.set("cursor", cursor);
      const result = await apiFetch<{
        items: AdminFamilyLink[];
        counts: FamilyLinkCounts;
        nextCursor: string | null;
      }>(`/admin/family/links?${params.toString()}`);
      setItems((current) => (reset ? result.items : [...current, ...result.items]));
      setCounts(result.counts);
      setCursor(result.nextCursor);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.familyLinksError));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    void load(true);
    // با تغییر فیلتر یا جست‌وجو دوباره بارگذاری می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, appliedQuery]);

  async function toggleDigest(link: AdminFamilyLink) {
    const reasonValue = requireReason();
    if (!reasonValue) return;
    setBusyId(link.id);
    try {
      await apiFetch(`/admin/family/links/${link.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reasonValue) },
        body: { weeklyDigestEnabled: !link.weeklyDigestEnabled, reason: reasonValue },
      });
      toast(m.admin.familyDigestUpdated, "success");
      setReason("");
      await load(true);
    } catch (toggleError) {
      setError(errorMessage(toggleError, m.admin.familyDigestToggleError));
    } finally {
      setBusyId(null);
    }
  }

  async function runConfirmed() {
    if (!confirm) return;
    const reasonValue = requireReason();
    if (!reasonValue) return;
    if (confirm.kind === "revoke") {
      setBusyId(confirm.link.id);
      try {
        await apiFetch(`/admin/family/links/${confirm.link.id}`, {
          method: "DELETE",
          headers: { "X-Admin-Reason": encodeHeaderValue(reasonValue) },
        });
        toast(m.admin.familyRevoked, "success");
        setConfirm(null);
        setReason("");
        await load(true);
      } catch (revokeError) {
        setError(errorMessage(revokeError, m.admin.familyRevokeError));
      } finally {
        setBusyId(null);
      }
      return;
    }
    setRunningDigest(true);
    try {
      const result = await apiFetch<WeeklyDigestRunSummary>("/admin/family/weekly-digest/run", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reasonValue) },
        body: {},
      });
      setDigestResult(result);
      toast(m.admin.familyDigestRunDone, "success");
      setConfirm(null);
      setReason("");
      await load(true);
    } catch (runError) {
      setError(errorMessage(runError, m.admin.familyDigestRunError));
    } finally {
      setRunningDigest(false);
    }
  }

  const filters: Array<{ value: "" | "active" | "revoked"; label: string; total: number }> = [
    { value: "", label: m.admin.familyFilterAll, total: counts.active + counts.revoked },
    { value: "active", label: m.admin.familyFilterActive, total: counts.active },
    { value: "revoked", label: m.admin.familyFilterRevoked, total: counts.revoked },
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{m.admin.familyLinksTitle}</CardTitle>
          <CardDescription>{m.admin.familyLinksHint}</CardDescription>
        </div>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load(true)}>
          <Icon name="refresh" size={14} />
          {m.admin.auditRefresh}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={m.admin.familyLinksTitle}>
        {filters.map((filter) => (
          <button
            key={filter.value || "all"}
            type="button"
            aria-pressed={status === filter.value}
            onClick={() => {
              setStatus(filter.value);
              setConfirm(null);
            }}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs transition-colors",
              status === filter.value
                ? "bg-primary-soft font-bold text-text"
                : "text-text-muted hover:bg-muted hover:text-text",
            )}
          >
            {filter.label} ({formatNumber(filter.total, locale)})
          </button>
        ))}
      </div>

      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setAppliedQuery(query);
        }}
      >
        <div className="min-w-48 flex-1">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={m.admin.familySearchPlaceholder}
            aria-label={m.admin.familySearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
        <Button type="submit" size="sm" variant="secondary">
          {m.admin.search}
        </Button>
      </form>

      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <Input
          label={m.admin.familyReasonLabel}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={m.admin.flagReasonPlaceholder}
          maxLength={500}
        />
        <Button size="sm" variant="secondary" onClick={() => setConfirm({ kind: "digest" })}>
          {m.admin.familyDigestRun}
        </Button>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {confirm ? (
        <Card className={cn("mt-4", confirm.kind === "revoke" && "border-danger/40")}>
          <CardTitle>{confirm.kind === "revoke" ? m.admin.familyRevoke : m.admin.familyDigestRun}</CardTitle>
          <CardDescription>
            {confirm.kind === "revoke"
              ? m.admin.familyRevokeConfirmNamed
                  .replace("{parent}", confirm.link.parent.name ?? confirm.link.parent.phone ?? "—")
                  .replace("{child}", confirm.link.child.name ?? confirm.link.child.phone ?? "—")
              : m.admin.familyRunConfirm}
          </CardDescription>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={confirm.kind === "revoke" ? "danger" : "primary"}
              loading={confirm.kind === "revoke" ? busyId === confirm.link.id : runningDigest}
              onClick={() => void runConfirmed()}
            >
              {m.common.confirm}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              {m.common.cancel}
            </Button>
          </div>
        </Card>
      ) : null}

      {digestResult ? (
        <p className="mt-3 text-xs text-text-muted">
          {m.admin.familyDigestResult
            .replace("{checked}", formatNumber(digestResult.checked, locale))
            .replace("{sent}", formatNumber(digestResult.sent, locale))
            .replace("{notifications}", formatNumber(digestResult.notifications, locale))
            .replace("{emailsSent}", formatNumber(digestResult.emailsSent, locale))}
        </p>
      ) : null}

      {loading ? (
        <p role="status" className="mt-4 text-sm text-text-muted">
          {m.common.loading}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">{m.admin.familyLinksEmpty}</p>
      ) : (
        <>
          <div className="mt-4 overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{m.admin.familyParentCol}</Th>
                  <Th>{m.admin.familyChildCol}</Th>
                  <Th>{m.admin.familyLinkedCol}</Th>
                  <Th>{m.admin.familyDigestCol}</Th>
                  <Th>{m.admin.actions}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((link) => (
                  <tr key={link.id}>
                    <Td>
                      <p className="font-bold text-text">{link.parent.name ?? "—"}</p>
                      <p className="text-xs text-text-muted" dir="ltr">
                        {link.parent.phone ?? "—"} · {link.parent.email ?? "—"}
                      </p>
                    </Td>
                    <Td>
                      <p className="font-bold text-text">{link.child.name ?? "—"}</p>
                      <p className="text-xs text-text-muted" dir="ltr">
                        {link.child.phone ?? "—"} · {link.child.email ?? "—"}
                      </p>
                    </Td>
                    <Td className="text-xs text-text-muted">
                      <div className="flex flex-col gap-1">
                        <Badge tone={link.status === "active" ? "success" : "neutral"}>
                          {link.status === "active" ? m.admin.familyFilterActive : m.admin.familyFilterRevoked}
                        </Badge>
                        <span>{formatDate(link.createdAt, locale)}</span>
                        {link.revokedAt ? <span>{formatDate(link.revokedAt, locale)}</span> : null}
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-col items-start gap-1.5">
                        <Badge tone={link.weeklyDigestEnabled ? "success" : "neutral"}>
                          {link.weeklyDigestEnabled ? m.admin.familyDigestOn : m.admin.familyDigestOff}
                        </Badge>
                        <span className="text-[11px] text-text-muted">
                          {m.admin.familyLastDigest}: {link.lastDigestAt ? formatDate(link.lastDigestAt, locale) : m.admin.familyNeverDigest}
                        </span>
                        {link.status === "active" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId === link.id}
                            onClick={() => void toggleDigest(link)}
                          >
                            {link.weeklyDigestEnabled ? m.admin.familyDigestDisable : m.admin.familyDigestEnable}
                          </Button>
                        ) : null}
                      </div>
                    </Td>
                    <Td>
                      {link.status === "active" ? (
                        <Button size="sm" variant="danger" onClick={() => setConfirm({ kind: "revoke", link })}>
                          {m.admin.familyRevoke}
                        </Button>
                      ) : (
                        <Badge tone="neutral">{m.admin.familyFilterRevoked}</Badge>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <LoadMore hasMore={Boolean(cursor)} loading={loadingMore} onClick={() => void load(false)} />
        </>
      )}
    </Card>
  );
}
