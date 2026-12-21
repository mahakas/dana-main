"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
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

export function FlagsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const { toast } = useToast();
  const [key, setKey] = useState("");
  const [flag, setFlag] = useState<FeatureFlag | null>(null);
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      setFlags(await apiFetch<FeatureFlag[]>("/admin/flags"));
    } catch (listError) {
      setError(errorMessage(listError, m.admin.flagError));
    } finally {
      setListLoading(false);
    }
  }, [m.admin.flagError]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  function selectFlag(item: FeatureFlag) {
    setKey(item.key);
    setFlag(item);
    setEnabled(item.enabled);
    setReason("");
    setError(null);
    setTimeout(() => {
      document.getElementById("flag-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }

  const normalizedSearch = search.trim().toLowerCase();
  const filteredFlags = normalizedSearch
    ? flags.filter(
        (item) =>
          item.key.toLowerCase().includes(normalizedSearch) ||
          (item.description ?? "").toLowerCase().includes(normalizedSearch),
      )
    : flags;

  async function loadFlag() {
    const trimmed = key.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<FeatureFlag>(
        `/admin/flags/${encodeURIComponent(trimmed)}`,
      );
      setFlag(result);
      setEnabled(result.enabled);
      setFlags((current) =>
        current.some((item) => item.key === result.key)
          ? current.map((item) => (item.key === result.key ? result : item))
          : [...current, result].sort((a, b) => a.key.localeCompare(b.key)),
      );
    } catch (loadError) {
      setFlag(null);
      setError(errorMessage(loadError, m.admin.flagError));
    } finally {
      setLoading(false);
    }
  }

  async function saveFlag() {
    if (!flag) return;
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await apiFetch<FeatureFlag>(
        `/admin/flags/${encodeURIComponent(flag.key)}`,
        {
          method: "PATCH",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
          body: { enabled },
        },
      );
      setFlag(updated);
      setEnabled(updated.enabled);
      setFlags((current) => current.map((item) => (item.key === updated.key ? updated : item)));
      setReason("");
      toast(m.admin.flagSaved, "success");
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.flagError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm" as="h3">
            {m.admin.tabs.flags}
          </CardTitle>
          <Button size="sm" variant="ghost" loading={listLoading} onClick={() => void loadList()}>
            <Icon name="refresh" size={14} />
            {m.admin.auditRefresh}
          </Button>
        </div>
        <div className="mt-3">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.admin.flagSearchPlaceholder}
            aria-label={m.admin.flagSearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
        {listLoading ? (
          <p role="status" className="mt-3 text-xs text-text-muted">
            {m.common.loading}
          </p>
        ) : filteredFlags.length === 0 ? (
          <p className="mt-3 text-xs text-text-muted">{m.admin.flagsListEmpty}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border/60">
            {filteredFlags.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => selectFlag(item)}
                  aria-pressed={flag?.key === item.key}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-[10px] px-1 py-2.5 text-start transition-colors hover:bg-surface-2/70",
                    flag?.key === item.key && "bg-primary-soft/40",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span dir="ltr" className="block truncate font-mono text-xs font-bold text-text">
                      {item.key}
                    </span>
                    {item.description ? (
                      <span className="mt-0.5 block truncate text-[10px] text-text-muted">{item.description}</span>
                    ) : null}
                  </span>
                  <Badge tone={item.enabled ? "success" : "neutral"}>
                    {item.enabled ? m.admin.flagEnabled : m.admin.flagDisabled}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void loadFlag();
        }}
      >
        <div className="min-w-56 flex-1">
          <Input
            label={m.admin.flagKey}
            value={key}
            onChange={(event) => setKey(event.target.value)}
            placeholder={m.admin.flagKeyPlaceholder}
            dir="ltr"
          />
        </div>
        <Button type="submit" variant="secondary" loading={loading} disabled={!hydrated}>
          {m.admin.loadFlag}
        </Button>
      </form>

      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      {flag ? (
        <Card className="mt-4" id="flag-editor">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="font-mono text-sm" as="h3">
                {flag.key}
              </CardTitle>
              {flag.description ? (
                <CardDescription>{flag.description}</CardDescription>
              ) : null}
            </div>
            <Badge tone={flag.enabled ? "success" : "neutral"}>
              {flag.enabled ? m.admin.flagEnabled : m.admin.flagDisabled}
            </Badge>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled((value) => !value)}
              className={cn(
                "relative h-6 w-11 rounded-full transition-colors",
                enabled ? "bg-primary" : "bg-border",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[inset-inline-start]",
                  enabled ? "start-[22px]" : "start-0.5",
                )}
              />
            </button>
            <span className="text-sm text-text">
              {enabled ? m.admin.flagEnabled : m.admin.flagDisabled}
            </span>
          </div>

          <div className="mt-4 flex flex-col gap-3">
            <Input
              label={m.admin.flagReason}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={m.admin.flagReasonPlaceholder}
              maxLength={500}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-text-muted">
                {m.admin.flagUpdated}: {formatDate(flag.updatedAt, locale)}
              </span>
              <Button loading={saving} onClick={() => void saveFlag()}>
                {m.admin.saveFlag}
              </Button>
            </div>
          </div>
        </Card>
      ) : !loading && !error ? (
        <p className="mt-5 text-xs text-text-muted">{m.admin.flagNone}</p>
      ) : null}
    </div>
  );
}


type TeamConfirm =
  | { kind: "revoke"; member: AdminTeamMember }
  | { kind: "change"; member: AdminTeamMember; nextRole: AdminRole }
  | { kind: "restore"; member: AdminTeamMember; nextRole: AdminRole }
  | null;

export function TeamPanel({ canManage, currentUserId }: { canManage: boolean; currentUserId: string | null }) {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [userResults, setUserResults] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [role, setRole] = useState<AdminRole>("support");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<TeamConfirm>(null);
  const [filter, setFilter] = useState<"" | "active" | "revoked">("");
  const [memberQuery, setMemberQuery] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const members = await apiFetch<AdminTeamMember[]>("/admin/team");
      setItems(members);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.teamError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (canManage) void load();
    else setLoading(false);
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  async function searchUsers() {
    const query = userQuery.trim();
    if (query.length < 2) {
      setError(m.admin.teamSearchMin);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const page = await apiFetch<Paged<User>>(`/admin/users?q=${encodeURIComponent(query)}&limit=8`);
      setUserResults(page.items);
      if (page.items.length === 0) setError(m.admin.teamNoUserResults);
    } catch (searchError) {
      setError(errorMessage(searchError, m.admin.teamError));
    } finally {
      setSearching(false);
    }
  }

  function pickUser(user: User) {
    setSelectedUser(user);
    setUserQuery("");
    setUserResults([]);
    const existing = items.find((member) => member.userId === user.id && member.active);
    if (existing) setRole(existing.role);
  }

  async function saveMember() {
    if (!selectedUser) {
      setError(m.admin.teamSelectUserFirst);
      return;
    }
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch<AdminTeamMember>("/admin/team", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: { userId: selectedUser.id, role },
      });
      setSelectedUser(null);
      setReason("");
      toast(m.admin.teamSaved, "success");
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.teamError));
    } finally {
      setSaving(false);
    }
  }

  async function runConfirmed() {
    if (!confirm) return;
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const member = confirm.member;
    setBusyId(member.userId);
    setError(null);
    try {
      if (confirm.kind === "revoke") {
        await apiFetch<void>(`/admin/team/${member.userId}/revoke`, {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        });
        toast(m.admin.teamRevoked, "success");
      } else {
        await apiFetch<AdminTeamMember>("/admin/team", {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
          body: { userId: member.userId, role: confirm.nextRole },
        });
        toast(confirm.kind === "restore" ? m.admin.teamRestored : m.admin.teamRoleUpdated, "success");
      }
      setReason("");
      setConfirm(null);
      await load();
    } catch (actionError) {
      setError(errorMessage(actionError, m.admin.teamError));
    } finally {
      setBusyId(null);
    }
  }

  if (!canManage) {
    return <Alert tone="warning">{m.admin.teamOwnerOnly}</Alert>;
  }

  if (loading) {
    return (
      <Card>
        <SkeletonRows rows={3} />
      </Card>
    );
  }

  const ownerCount = items.filter((member) => member.active && member.role === "owner").length;
  const activeCount = items.filter((member) => member.active).length;
  const revokedCount = items.length - activeCount;
  const filteredItems = items.filter((member) => {
    if (filter === "active" && !member.active) return false;
    if (filter === "revoked" && member.active) return false;
    const query = memberQuery.trim().toLowerCase();
    if (!query) return true;
    return [
      member.name,
      member.phone,
      member.email,
      member.role,
      m.labels.roles[member.role],
    ].some((value) => String(value ?? "").toLowerCase().includes(query));
  });
  const existingMember = selectedUser
    ? items.find((member) => member.userId === selectedUser.id && member.active) ?? null
    : null;

  return (
    <div>
      <h2 className="text-base font-extrabold text-text">{m.admin.teamTitle}</h2>
      <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.teamHint}</p>

      <Card className="mt-4">
        <CardTitle>{m.admin.teamAdd}</CardTitle>
        {selectedUser ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/25 bg-primary-soft/50 px-3 py-2">
            <div>
              <p className="text-sm font-bold text-text">{selectedUser.name ?? "—"}</p>
              <p className="text-xs text-text-muted" dir="ltr">
                {selectedUser.phone ?? "—"} · {selectedUser.email ?? "—"}
              </p>
              {existingMember ? (
                <p className="mt-1 text-[11px] text-text-muted">
                  {m.admin.teamAlreadyMember.replace("{role}", m.labels.roles[existingMember.role])}
                </p>
              ) : null}
            </div>
            <Button size="sm" variant="ghost" onClick={() => setSelectedUser(null)}>
              {m.admin.teamClearSelection}
            </Button>
          </div>
        ) : (
          <>
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void searchUsers();
              }}
            >
              <div className="min-w-48 flex-1">
                <Input
                  label={m.admin.teamUserSearch}
                  value={userQuery}
                  onChange={(event) => setUserQuery(event.target.value)}
                  placeholder={m.admin.teamUserSearchPlaceholder}
                  className="h-10 text-xs"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary" loading={searching}>
                {m.admin.search}
              </Button>
            </form>
            {userResults.length > 0 ? (
              <ul className="mt-2 divide-y divide-border rounded-md border border-border">
                {userResults.map((user) => (
                  <li key={user.id}>
                    <button
                      type="button"
                      onClick={() => pickUser(user)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-start transition-colors hover:bg-muted"
                    >
                      <span>
                        <span className="block text-sm font-bold text-text">{user.name ?? "—"}</span>
                        <span className="block text-xs text-text-muted" dir="ltr">
                          {user.phone ?? "—"} · {user.email ?? "—"}
                        </span>
                      </span>
                      <Badge tone="neutral">{m.labels.roles[user.role]}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="team-role" className="text-sm font-semibold text-text">
              {m.admin.teamRole}
            </label>
            <select
              id="team-role"
              value={role}
              onChange={(event) => setRole(event.target.value as AdminRole)}
              className="h-11 rounded-md border border-border bg-surface px-3 text-sm text-text focus:border-primary focus:outline-none"
            >
              {ADMIN_ROLES.map((item) => (
                <option key={item} value={item}>
                  {m.labels.roles[item]}
                </option>
              ))}
            </select>
          </div>
          <Input
            label={m.admin.settingsReason}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={m.admin.flagReasonPlaceholder}
            maxLength={500}
          />
        </div>
        <div className="mt-3 flex justify-end">
          <Button loading={saving} disabled={!selectedUser} onClick={() => void saveMember()}>
            {m.admin.teamAdd}
          </Button>
        </div>
      </Card>

      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      {confirm ? (
        <Card className={cn("mt-4", confirm.kind === "revoke" && "border-danger/40")}>
          <CardTitle>
            {confirm.kind === "revoke"
              ? m.admin.teamRevoke
              : confirm.kind === "restore"
                ? m.admin.teamRestore
                : m.admin.teamChangeRole}
          </CardTitle>
          <CardDescription>
            {confirm.kind === "revoke"
              ? m.admin.teamRevokeConfirmNamed.replace("{name}", confirm.member.name ?? confirm.member.phone ?? "—")
              : confirm.kind === "restore"
                ? m.admin.teamRestoreConfirm
                    .replace("{name}", confirm.member.name ?? confirm.member.phone ?? "—")
                    .replace("{role}", m.labels.roles[confirm.nextRole])
                : m.admin.teamChangeConfirm
                    .replace("{name}", confirm.member.name ?? confirm.member.phone ?? "—")
                    .replace("{from}", m.labels.roles[confirm.member.role])
                    .replace("{to}", m.labels.roles[confirm.nextRole])}
          </CardDescription>
          {confirm.kind !== "revoke" ? (
            <div className="mt-3 max-w-xs">
              <label htmlFor="team-confirm-role" className="text-sm font-semibold text-text">
                {m.admin.teamRole}
              </label>
              <select
                id="team-confirm-role"
                value={confirm.nextRole}
                onChange={(event) =>
                  setConfirm((current) =>
                    current && current.kind !== "revoke"
                      ? { ...current, nextRole: event.target.value as AdminRole }
                      : current,
                  )
                }
                className="mt-1.5 h-11 w-full rounded-md border border-border bg-surface px-3 text-sm text-text focus:border-primary focus:outline-none"
              >
                {ADMIN_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {m.labels.roles[item]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={confirm.kind === "revoke" ? "danger" : "primary"}
              loading={busyId === confirm.member.userId}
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

      <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label={m.admin.teamTitle}>
        {(
          [
            ["", m.admin.teamFilterAll, items.length],
            ["active", m.admin.teamStatusActive, activeCount],
            ["revoked", m.admin.teamStatusRevoked, revokedCount],
          ] as const
        ).map(([value, label, total]) => (
          <button
            key={value || "all"}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs transition-colors",
              filter === value ? "bg-primary-soft font-bold text-text" : "text-text-muted hover:bg-muted hover:text-text",
            )}
          >
            {label} ({formatNumber(total, locale)})
          </button>
        ))}
        <div className="ms-auto w-full max-w-xs">
          <Input
            value={memberQuery}
            onChange={(event) => setMemberQuery(event.target.value)}
            placeholder={m.admin.teamMemberSearchPlaceholder}
            aria-label={m.admin.teamMemberSearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
      </div>

      <div className="mt-3">
        {filteredItems.length === 0 ? (
          <EmptyState icon="shield" title={m.admin.teamEmpty} />
        ) : (
          <Table caption={m.admin.teamTitle}>
            <thead>
              <tr>
                <Th>{m.admin.userCol}</Th>
                <Th>{m.admin.phoneCol}</Th>
                <Th>{m.admin.roleCol}</Th>
                <Th>{m.admin.statusCol}</Th>
                <Th>{m.admin.joinedCol}</Th>
                <Th>{m.admin.actions}</Th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((member) => {
                const isSelf = member.userId === currentUserId;
                const isLastOwner = member.active && member.role === "owner" && ownerCount <= 1;
                const locked = isSelf || isLastOwner;
                return (
                  <tr key={member.userId}>
                    <Td>
                      <span className="flex flex-wrap items-center gap-1.5 font-bold">
                        {member.name ?? "—"}
                        {isSelf ? <Badge tone="primary">{m.admin.teamYou}</Badge> : null}
                        {isLastOwner ? <Badge tone="warning">{m.admin.teamLastOwnerBadge}</Badge> : null}
                      </span>
                      <span className="block text-xs text-text-muted" dir="ltr">
                        {member.email ?? "—"}
                      </span>
                    </Td>
                    <Td>
                      <bdi dir="ltr" className="font-mono text-xs">
                        {member.phone ?? "—"}
                      </bdi>
                    </Td>
                    <Td className="text-xs">{m.labels.roles[member.role]}</Td>
                    <Td>
                      <Badge tone={member.active ? "success" : "neutral"}>
                        {member.active ? m.admin.teamStatusActive : m.admin.teamStatusRevoked}
                      </Badge>
                    </Td>
                    <Td className="text-xs text-text-muted">
                      {formatDate(member.createdAt, locale)}
                      {member.revokedAt ? <span className="block">{formatDate(member.revokedAt, locale)}</span> : null}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        {member.active ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={locked}
                              title={isSelf ? m.admin.teamSelfLocked : isLastOwner ? m.admin.teamLastOwnerLocked : undefined}
                              onClick={() => setConfirm({ kind: "change", member, nextRole: member.role })}
                            >
                              {m.admin.teamChangeRole}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={locked}
                              title={isSelf ? m.admin.teamSelfLocked : isLastOwner ? m.admin.teamLastOwnerLocked : undefined}
                              onClick={() => setConfirm({ kind: "revoke", member })}
                            >
                              {m.admin.teamRevoke}
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="soft"
                            onClick={() => setConfirm({ kind: "restore", member, nextRole: member.role })}
                          >
                            {m.admin.teamRestore}
                          </Button>
                        )}
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </div>
    </div>
  );
}


export function SettingsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminSetting[]>([]);
  const [draft, setDraft] = useState<Record<string, boolean | number | string>>({});
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<AdminSetting[]>("/admin/settings");
      setItems(result);
      setDraft(Object.fromEntries(result.map((item) => [item.key, item.value])));
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.settingsError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(item: AdminSetting) {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const rawValue = draft[item.key] ?? item.value;
    const value =
      item.type === "number"
        ? Math.trunc(Number(rawValue))
        : item.type === "boolean"
          ? rawValue === true
          : String(rawValue);
    setSavingKey(item.key);
    setError(null);
    try {
      const updated = await apiFetch<AdminSetting>(
        `/admin/settings/${encodeURIComponent(item.key)}`,
        {
          method: "PATCH",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
          body: { value },
        },
      );
      setItems((current) => current.map((entry) => (entry.key === updated.key ? updated : entry)));
      setDraft((current) => ({ ...current, [updated.key]: updated.value }));
      setReason("");
      toast(m.admin.settingsSaved, "success");
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.settingsError));
    } finally {
      setSavingKey(null);
    }
  }

  if (loading) {
    return (
      <p className="py-8 text-center text-sm text-text-muted" role="status">
        {m.common.loading}
      </p>
    );
  }

  const normalizedSearch = search.trim().toLowerCase();
  const filteredItems = normalizedSearch
    ? items.filter((item) =>
        [item.key, item.labelFa, item.labelEn, item.descriptionFa, item.descriptionEn]
          .filter(Boolean)
          .some((text) => String(text).toLowerCase().includes(normalizedSearch)),
      )
    : items;
  const dirtyCount = items.filter((item) => (draft[item.key] ?? item.value) !== item.value).length;

  return (
    <div className="max-w-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-text">{m.admin.settingsTitle}</h2>
        {dirtyCount > 0 ? (
          <Badge tone="warning">
            {m.admin.settingsUnsaved}: {formatNumber(dirtyCount, locale)}
          </Badge>
        ) : null}
      </div>
      <p className="mt-1 text-xs leading-6 text-text-muted">{m.admin.settingsHint}</p>

      <div className="mt-4">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={m.admin.settingsSearchPlaceholder}
          aria-label={m.admin.settingsSearchPlaceholder}
          className="h-10 text-xs"
        />
      </div>

      <div className="mt-3">
        <Input
          label={m.admin.settingsReason}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={m.admin.flagReasonPlaceholder}
          maxLength={500}
        />
      </div>

      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      <div className="mt-4 flex flex-col gap-3">
        {filteredItems.length === 0 ? (
          <p className="text-sm text-text-muted">{m.admin.settingsNoResults}</p>
        ) : null}
        {filteredItems.map((item) => {
          const draftValue = draft[item.key] ?? item.value;
          const dirty = draftValue !== item.value;
          const itemLabel = locale === "en" ? item.labelEn : item.labelFa;
          const itemDescription = locale === "en" ? item.descriptionEn : item.descriptionFa;
          return (
            <Card key={item.key}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm" as="h3">
                    {itemLabel}
                  </CardTitle>
                  <CardDescription>{itemDescription}</CardDescription>
                </div>
                <Badge
                  tone={
                    item.type === "boolean"
                      ? item.value
                        ? "success"
                        : "neutral"
                      : "neutral"
                  }
                >
                  {item.type === "number"
                    ? formatNumber(Number(item.value), locale)
                    : item.type === "text"
                      ? m.admin.settingsTextBadge
                      : item.value
                        ? m.admin.flagEnabled
                        : m.admin.flagDisabled}
                </Badge>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                {item.type === "number" ? (
                  <div className="w-44">
                    <Input
                      label={m.admin.settingsValue}
                      type="number"
                      min={item.min ?? 0}
                      max={item.max ?? 1_000_000}
                      step={1}
                      dir="ltr"
                      value={String(draftValue)}
                      onChange={(event) => {
                        const parsed = Number.parseInt(event.target.value, 10);
                        setDraft((current) => ({
                          ...current,
                          [item.key]: Number.isNaN(parsed) ? 0 : parsed,
                        }));
                      }}
                    />
                  </div>
                ) : item.type === "text" ? (
                  <div className="min-w-0 flex-1">
                    <label className="mb-1 block text-xs text-text-muted" htmlFor={`setting-${item.key}`}>
                      {m.admin.settingsValue}
                    </label>
                    <textarea
                      id={`setting-${item.key}`}
                      dir={item.key === "android_assetlinks_fingerprints" || item.key === "iap_product_map" ? "ltr" : undefined}
                      rows={item.key === "android_assetlinks_fingerprints" ? 3 : 4}
                      maxLength={item.maxLength ?? 8000}
                      value={String(draftValue)}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, [item.key]: event.target.value }))
                      }
                      className="w-full rounded-md border border-border bg-bg px-3 py-2 font-mono text-xs text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draftValue === true}
                      aria-label={itemLabel}
                      onClick={() =>
                        setDraft((current) => ({ ...current, [item.key]: !draftValue }))
                      }
                      className={cn(
                        "relative h-6 w-11 rounded-full transition-colors",
                        draftValue === true ? "bg-primary" : "bg-border",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[inset-inline-start]",
                          draftValue === true ? "start-[22px]" : "start-0.5",
                        )}
                      />
                    </button>
                    <span className="text-sm text-text">
                      {draftValue === true ? m.admin.flagEnabled : m.admin.flagDisabled}
                    </span>
                  </div>
                )}
                <Button
                  size="sm"
                  loading={savingKey === item.key}
                  disabled={!dirty}
                  onClick={() => void save(item)}
                >
                  {m.admin.settingsSave}
                </Button>
              </div>

              <p className="mt-3 text-[11px] text-text-muted">
                {m.admin.flagUpdated}: {formatDate(item.updatedAt, locale)}
              </p>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

