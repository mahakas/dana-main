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
  User,
  UserStatus,
  WeeklyDigestRunSummary,
} from "@/lib/types";
import { ADMIN_ROLES, PAYMENT_STATUSES, LoadMore, draftFromPlan, limitNumber, paymentStatusTone, refundStatusTone, userStatusTone } from "./shared";
import type { PlanDraft } from "./shared";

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
  const [actionReason, setActionReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  async function actOnUser(user: User) {
    if (actionReason.trim().length < 5) {
      setActionError(m.admin.reasonRequired);
      return;
    }
    setActingId(user.id);
    setActionError(null);
    try {
      const reason = actionReason.trim();
      if (user.status === "suspended") {
        await apiFetch<void>(`/admin/users/${user.id}/unsuspend`, {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
          body: { reason },
        });
        toast(m.admin.userUnsuspended, "success");
      } else {
        await apiFetch<void>(`/admin/users/${user.id}/suspend`, {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
          body: { reason, kind: "temporary" },
        });
        toast(m.admin.userSuspended, "success");
      }
      setActionReason("");
      setConfirmId(null);
      await load(true);
    } catch (actionFailure) {
      setActionError(errorMessage(actionFailure, m.admin.userActionError));
    } finally {
      setActingId(null);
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

      <div className="mt-3 max-w-xl">
        <Input
          label={m.admin.userActionReason}
          value={actionReason}
          onChange={(event) => setActionReason(event.target.value)}
          placeholder={m.admin.flagReasonPlaceholder}
          maxLength={500}
        />
      </div>
      {actionError ? (
        <Alert tone="error" className="mt-3">
          {actionError}
        </Alert>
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
          <EmptyState
            icon="user"
            title={appliedQuery || status ? m.admin.emptyFilteredUsers : m.admin.emptyUsers}
          />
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
                    <Td className="font-bold">{user.name ?? "—"}</Td>
                    <Td>
                      <bdi dir="ltr" className="font-mono text-xs">
                        {user.phone}
                      </bdi>
                    </Td>
                    <Td className="text-xs">{m.labels.roles[user.role]}</Td>
                    <Td>
                      <Badge tone={userStatusTone[user.status]}>
                        {m.labels.userStatus[user.status]}
                      </Badge>
                    </Td>
                    <Td className="text-xs">{user.plan ?? "—"}</Td>
                    <Td className="text-xs text-text-muted">
                      {formatDate(user.createdAt, locale)}
                    </Td>
                    <Td>
                      {user.status === "deleted" ? (
                        <span className="text-xs text-text-muted">—</span>
                      ) : confirmId === user.id ? (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={user.status === "suspended" ? "secondary" : "danger"}
                            loading={actingId === user.id}
                            onClick={() => void actOnUser(user)}
                          >
                            {m.common.confirm}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                            {m.common.cancel}
                          </Button>
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant={user.status === "suspended" ? "secondary" : "ghost"}
                          onClick={() => {
                            if (actionReason.trim().length < 5) {
                              setActionError(m.admin.reasonRequired);
                              return;
                            }
                            setActionError(null);
                            setConfirmId(user.id);
                          }}
                        >
                          {user.status === "suspended" ? m.admin.unsuspendUser : m.admin.suspendUser}
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <LoadMore
              hasMore={Boolean(cursor)}
              loading={loadingMore}
              onClick={() => void load(false)}
            />
          </>
        )}
      </div>
    </div>
  );
}


export function RoleRequestsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminRoleRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; decision: "approve" | "reject" } | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<{ items: AdminRoleRequest[] }>("/admin/role-requests?status=pending");
      setItems(result.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.roleError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function review(request: AdminRoleRequest, decision: "approve" | "reject") {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setBusyId(request.id);
    setError(null);
    try {
      await apiFetch(`/admin/role-requests/${request.id}/${decision}`, {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: { reason: reason.trim() },
      });
      setReason("");
      setConfirm(null);
      toast(m.admin.roleDone, "success");
      await load();
    } catch (reviewError) {
      setError(errorMessage(reviewError, m.admin.roleError));
    } finally {
      setBusyId(null);
    }
  }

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
      <div className="mt-4 max-w-md">
        <Input
          label={m.admin.reasonLabel}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
        />
      </div>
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
          {items.map((request) => (
            <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border px-4 py-3">
              <div>
                <p className="text-sm font-bold text-text">
                  {request.userName ?? ""} ·{" "}
                  {request.role === "teacher" ? m.admin.roleTeacher : m.admin.roleParent}
                </p>
                <p className="text-xs text-text-muted">
                  <span dir="ltr">{request.userPhone ?? ""}</span> · {formatDate(request.createdAt, locale)}
                  {request.note ? ` · ${request.note}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {confirm?.id === request.id ? (
                  <>
                    <Button
                      size="sm"
                      variant={confirm.decision === "reject" ? "danger" : "primary"}
                      loading={busyId === request.id}
                      onClick={() => void review(request, confirm.decision)}
                    >
                      {m.common.confirm}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                      {m.common.cancel}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (reason.trim().length < 5) {
                          setError(m.admin.reasonRequired);
                          return;
                        }
                        setError(null);
                        setConfirm({ id: request.id, decision: "approve" });
                      }}
                    >
                      {m.admin.roleApprove}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        if (reason.trim().length < 5) {
                          setError(m.admin.reasonRequired);
                          return;
                        }
                        setError(null);
                        setConfirm({ id: request.id, decision: "reject" });
                      }}
                    >
                      {m.admin.roleReject}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}


export function FamilyLinksPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminFamilyLink[]>([]);
  const [filter, setFilter] = useState<"" | "active" | "revoked">("");
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [runningDigest, setRunningDigest] = useState(false);
  const [digestConfirm, setDigestConfirm] = useState(false);
  const [digestResult, setDigestResult] = useState<WeeklyDigestRunSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(status: "" | "active" | "revoked" = filter) {
    setLoading(true);
    setError(null);
    try {
      const query = status ? `?limit=50&status=${status}` : "?limit=50";
      const result = await apiFetch<{ items: AdminFamilyLink[] }>(`/admin/family/links${query}`);
      setItems(result.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.familyLinksError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load("");
    // فقط در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function changeFilter(next: "" | "active" | "revoked") {
    setFilter(next);
    setConfirmId(null);
    void load(next);
  }

  async function revoke(link: AdminFamilyLink) {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setBusyId(link.id);
    setError(null);
    try {
      await apiFetch(`/admin/family/links/${link.id}`, {
        method: "DELETE",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
      });
      setReason("");
      setConfirmId(null);
      toast(m.admin.familyRevoked, "success");
      await load();
    } catch (revokeError) {
      setError(errorMessage(revokeError, m.admin.familyRevokeError));
    } finally {
      setBusyId(null);
    }
  }

  async function runDigest() {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setRunningDigest(true);
    setError(null);
    try {
      const result = await apiFetch<WeeklyDigestRunSummary>("/admin/family/weekly-digest/run", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: {},
      });
      setDigestResult(result);
      setReason("");
      setDigestConfirm(false);
      toast(m.admin.familyDigestRunDone, "success");
      await load();
    } catch (runError) {
      setError(errorMessage(runError, m.admin.familyDigestRunError));
    } finally {
      setRunningDigest(false);
    }
  }

  return (
    <Card>
      <CardTitle>{m.admin.familyLinksTitle}</CardTitle>
      <CardDescription>{m.admin.familyLinksHint}</CardDescription>
      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <Input label={m.admin.reasonLabel} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} />
        <div className="flex flex-wrap gap-2">
          {digestConfirm ? (
            <>
              <Button variant="secondary" size="sm" loading={runningDigest} onClick={() => void runDigest()}>
                {m.common.confirm}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDigestConfirm(false)}>
                {m.common.cancel}
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (reason.trim().length < 5) {
                  setError(m.admin.reasonRequired);
                  return;
                }
                setError(null);
                setDigestConfirm(true);
              }}
            >
              {m.admin.familyDigestRun}
            </Button>
          )}
        </div>
      </div>
      {digestResult ? (
        <p className="mt-3 text-xs text-text-muted">
          {m.admin.familyDigestResult
            .replace("{checked}", formatNumber(digestResult.checked, locale))
            .replace("{sent}", formatNumber(digestResult.sent, locale))
            .replace("{notifications}", formatNumber(digestResult.notifications, locale))
            .replace("{emailsSent}", formatNumber(digestResult.emailsSent, locale))}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={m.admin.familyLinksTitle}>
        {(
          [
            ["", m.admin.familyFilterAll],
            ["active", m.admin.familyFilterActive],
            ["revoked", m.admin.familyFilterRevoked],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value || "all"}
            type="button"
            aria-pressed={filter === value}
            onClick={() => changeFilter(value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs transition-colors",
              filter === value
                ? "bg-primary-soft font-bold text-text"
                : "text-text-muted hover:bg-muted hover:text-text",
            )}
          >
            {label}
          </button>
        ))}
      </div>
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
        <p className="mt-4 text-sm text-text-muted">{m.admin.familyLinksEmpty}</p>
      ) : (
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
                    {formatDate(link.createdAt, locale)}
                    {link.revokedAt ? ` · ${formatDate(link.revokedAt, locale)}` : ""}
                  </Td>
                  <Td>
                    <Badge tone={link.weeklyDigestEnabled ? "success" : "neutral"}>
                      {link.weeklyDigestEnabled ? m.admin.familyDigestOn : m.admin.familyDigestOff}
                    </Badge>
                  </Td>
                  <Td>
                    {link.status === "active" ? (
                      confirmId === link.id ? (
                        <span className="flex items-center gap-2">
                          <Button
                            variant="danger"
                            size="sm"
                            loading={busyId === link.id}
                            onClick={() => void revoke(link)}
                          >
                            {m.common.confirm}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>
                            {m.common.cancel}
                          </Button>
                        </span>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            if (reason.trim().length < 5) {
                              setError(m.admin.reasonRequired);
                              return;
                            }
                            setError(null);
                            setConfirmId(link.id);
                          }}
                        >
                          {m.admin.familyRevoke}
                        </Button>
                      )
                    ) : (
                      <Badge tone="neutral">{m.admin.familyFilterRevoked}</Badge>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}

