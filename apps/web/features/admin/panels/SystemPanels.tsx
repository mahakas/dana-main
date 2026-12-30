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

interface FlagDraft {
  key: string;
  description: string;
  enabled: boolean;
  percent: string;
  plansText: string;
}

const EMPTY_FLAG_DRAFT: FlagDraft = {
  key: "",
  description: "",
  enabled: false,
  percent: "",
  plansText: "",
};

function rolloutPercentValue(item: FeatureFlag): number | null {
  const rollout = item.rollout ?? {};
  return typeof rollout.percent === "number" ? rollout.percent : null;
}

function flagDraft(item: FeatureFlag): FlagDraft {
  const rollout = item.rollout ?? {};
  return {
    key: item.key,
    description: item.description ?? "",
    enabled: item.enabled,
    percent: typeof rollout.percent === "number" ? String(rollout.percent) : "",
    plansText: Array.isArray(rollout.plans)
      ? rollout.plans.filter((plan): plan is string => typeof plan === "string").join(", ")
      : "",
  };
}

export function FlagsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const { toast } = useToast();
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"" | "enabled" | "disabled" | "rollout">("");
  const [original, setOriginal] = useState<FeatureFlag | null>(null);
  const [draft, setDraft] = useState<FlagDraft | null>(null);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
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
    setOriginal(item);
    setDraft(flagDraft(item));
    setReason("");
    setConfirming(false);
    setError(null);
  }

  function startNew() {
    setOriginal(null);
    setDraft({ ...EMPTY_FLAG_DRAFT });
    setReason("");
    setConfirming(false);
    setError(null);
  }

  const normalizedSearch = search.trim().toLowerCase();
  const filteredFlags = flags.filter((item) => {
    if (filter === "enabled" && !item.enabled) return false;
    if (filter === "disabled" && item.enabled) return false;
    if (filter === "rollout" && rolloutPercentValue(item) === null) return false;
    if (!normalizedSearch) return true;
    return (
      item.key.toLowerCase().includes(normalizedSearch) ||
      (item.description ?? "").toLowerCase().includes(normalizedSearch)
    );
  });

  const enabledCount = flags.filter((item) => item.enabled).length;
  const rolloutCount = flags.filter((item) => rolloutPercentValue(item) !== null).length;

  function buildRollout(current: FlagDraft): { rollout: Record<string, unknown>; problem: string | null } {
    const base = original?.rollout ?? {};
    const rollout: Record<string, unknown> = { ...base };
    if (current.percent.trim()) {
      const percent = Number(current.percent);
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        return { rollout, problem: m.admin.flagRolloutInvalid };
      }
      rollout.percent = percent;
    } else {
      delete rollout.percent;
    }
    const plans = current.plansText
      .split(",")
      .map((plan) => plan.trim())
      .filter((plan) => plan.length > 0);
    if (plans.length > 0) rollout.plans = plans;
    else delete rollout.plans;
    return { rollout, problem: null };
  }

  function flagChanges(): string[] {
    if (!draft) return [];
    const changes: string[] = [];
    if (!original) {
      changes.push(m.admin.flagConfirmCreate);
      return changes;
    }
    if (draft.enabled !== original.enabled) {
      changes.push(draft.enabled ? m.admin.flagConfirmEnable : m.admin.flagConfirmDisable);
    }
    const { rollout } = buildRollout(draft);
    const percent = typeof rollout.percent === "number" ? rollout.percent : null;
    const plans = Array.isArray(rollout.plans) ? rollout.plans.join(", ") : "";
    const originalPercent = rolloutPercentValue(original);
    const originalPlans = Array.isArray(original.rollout?.plans)
      ? original.rollout.plans.filter((plan): plan is string => typeof plan === "string").join(", ")
      : "";
    if (percent !== originalPercent || plans !== originalPlans) {
      changes.push(
        m.admin.flagConfirmRollout.replace(
          "{value}",
          percent === null ? m.admin.flagRolloutOff : `${formatNumber(percent, locale)}٪`,
        ).replace("{plans}", plans || "—"),
      );
    }
    if (draft.description.trim() !== (original.description ?? "")) {
      changes.push(m.admin.flagConfirmDescription);
    }
    return changes;
  }

  const dirty =
    draft !== null &&
    (original
      ? JSON.stringify(draft) !== JSON.stringify(flagDraft(original))
      : JSON.stringify(draft) !== JSON.stringify(EMPTY_FLAG_DRAFT));
  const changes = flagChanges();
  const stale =
    original !== null && Date.now() - new Date(original.updatedAt).getTime() > 90 * 24 * 60 * 60 * 1000;

  async function saveFlag() {
    if (!draft) return;
    const key = draft.key.trim();
    if (!key) {
      setError(m.admin.flagError);
      return;
    }
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const { rollout, problem } = buildRollout(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await apiFetch<FeatureFlag>(`/admin/flags/${encodeURIComponent(key)}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: {
          description: draft.description.trim(),
          enabled: draft.enabled,
          rollout,
        },
      });
      setOriginal(updated);
      setDraft(flagDraft(updated));
      setFlags((current) =>
        current.some((item) => item.key === updated.key)
          ? current.map((item) => (item.key === updated.key ? updated : item))
          : [...current, updated].sort((a, b) => a.key.localeCompare(b.key)),
      );
      setReason("");
      setConfirming(false);
      toast(m.admin.flagSaved, "success");
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.flagError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-text">{m.admin.tabs.flags}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.flagsHint}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" loading={listLoading} onClick={() => void loadList()}>
            <Icon name="refresh" size={14} />
            {m.admin.auditRefresh}
          </Button>
          <Button size="sm" onClick={startNew}>
            {m.admin.flagNew}
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={m.admin.tabs.flags}>
        {(
          [
            ["", flags.length, m.admin.filterAll],
            ["enabled", enabledCount, m.admin.flagEnabled],
            ["disabled", flags.length - enabledCount, m.admin.flagDisabled],
            ["rollout", rolloutCount, m.admin.flagRolloutShort],
          ] as const
        ).map(([value, count, label]) => (
          <button
            key={value || "all"}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(filter === value ? "" : value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
              filter === value
                ? "border-primary/30 bg-primary-soft text-text"
                : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
            )}
          >
            {`${label} (${formatNumber(count, locale)})`}
          </button>
        ))}
      </div>

      <Card className="mt-3">
        <div>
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
          <SkeletonRows rows={4} />
        ) : filteredFlags.length === 0 ? (
          <p className="mt-3 text-xs text-text-muted">{m.admin.flagsListEmpty}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border/60">
            {filteredFlags.map((item) => {
              const percent = rolloutPercentValue(item);
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => selectFlag(item)}
                    aria-pressed={original?.key === item.key}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-[10px] px-1 py-2.5 text-start transition-colors hover:bg-surface-2/70",
                      original?.key === item.key && "bg-primary-soft/40",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span dir="ltr" className="block truncate font-mono text-xs font-bold text-text">
                        {item.key}
                      </span>
                      {item.description ? (
                        <span className="mt-0.5 block truncate text-[10px] text-text-muted">
                          {item.description}
                        </span>
                      ) : null}
                    </span>
                    {percent !== null ? (
                      <Badge tone="warning">{`${formatNumber(percent, locale)}٪`}</Badge>
                    ) : null}
                    <Badge tone={item.enabled ? "success" : "neutral"}>
                      {item.enabled ? m.admin.flagEnabled : m.admin.flagDisabled}
                    </Badge>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      {draft ? (
        <Card className="mt-4" id="flag-editor">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle className="flex flex-wrap items-center gap-2 font-mono text-sm" as="h3">
              {original ? original.key : m.admin.flagNew}
              <Badge tone={draft.enabled ? "success" : "neutral"}>
                {draft.enabled ? m.admin.flagEnabled : m.admin.flagDisabled}
              </Badge>
              {dirty ? <Badge tone="warning">{m.admin.flagUnsaved}</Badge> : null}
              {stale ? <Badge tone="warning">{m.admin.flagStale}</Badge> : null}
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {m.admin.paymentCloseDetails}
            </Button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Input
              label={m.admin.flagKey}
              value={draft.key}
              onChange={(event) =>
                setDraft({ ...draft, key: event.target.value.trim().toLowerCase().replace(/\s+/g, "-") })
              }
              placeholder={m.admin.flagKeyPlaceholder}
              dir="ltr"
              disabled={original !== null}
              maxLength={100}
            />
            <Input
              label={m.admin.flagDescription}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              maxLength={200}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="flag-enabled" className="text-sm font-semibold text-text">
                {draft.enabled ? m.admin.flagEnabled : m.admin.flagDisabled}
              </label>
              <button
                id="flag-enabled"
                type="button"
                role="switch"
                aria-checked={draft.enabled}
                onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
                className={cn(
                  "relative h-6 w-11 rounded-full transition-colors",
                  draft.enabled ? "bg-primary" : "bg-border",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[inset-inline-start]",
                    draft.enabled ? "start-[22px]" : "start-0.5",
                  )}
                />
              </button>
            </div>
            <Input
              label={m.admin.flagRolloutPercent}
              value={draft.percent}
              onChange={(event) => setDraft({ ...draft, percent: event.target.value })}
              inputMode="numeric"
              dir="ltr"
              placeholder="0-100"
            />
            <div className="sm:col-span-2">
              <Input
                label={m.admin.flagRolloutPlans}
                value={draft.plansText}
                onChange={(event) => setDraft({ ...draft, plansText: event.target.value })}
                placeholder="plus, pro"
                dir="ltr"
              />
              <p className="mt-1 text-[11px] text-text-muted">{m.admin.flagRolloutPlansHint}</p>
            </div>
          </div>

          {original ? (
            <p className="mt-3 text-[11px] text-text-muted">
              {m.admin.flagUpdatedBy}: <b>{original.updatedByName ?? "—"}</b> ·{" "}
              {formatDate(original.updatedAt, locale)}
            </p>
          ) : null}

          {confirming ? (
            <div className="mt-3 rounded-[12px] border border-primary/40 bg-primary-soft/40 p-3">
              <p className="text-xs font-extrabold text-text">{m.admin.flagConfirmTitle}</p>
              <ul className="mt-2 list-inside list-disc space-y-0.5 text-[11px] leading-6 text-text-muted">
                {changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
              <div className="mt-2 max-w-md">
                <Input
                  label={m.admin.flagReason}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder={m.admin.flagReasonPlaceholder}
                  maxLength={500}
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" loading={saving} onClick={() => void saveFlag()}>
                  {m.admin.planConfirmSave}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                  {m.common.cancel}
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={!dirty}
                onClick={() => {
                  if (original) setDraft(flagDraft(original));
                  else setDraft({ ...EMPTY_FLAG_DRAFT });
                  setReason("");
                }}
              >
                {m.admin.flagReset}
              </Button>
              <Button size="sm" disabled={!dirty || !hydrated} onClick={() => setConfirming(true)}>
                {m.admin.saveFlag}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <p className="mt-5 text-xs text-text-muted">{m.admin.flagNone}</p>
      )}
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


const SETTING_GROUP_ORDER = [
  "platform",
  "security",
  "auth",
  "chat",
  "materials",
  "learning",
  "payments",
  "family",
  "engagement",
  "content",
];

type SettingValue = boolean | number | string;

export function SettingsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminSetting[]>([]);
  const [draft, setDraft] = useState<Record<string, SettingValue>>({});
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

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

  const label = (item: AdminSetting): string => (locale === "en" ? item.labelEn : item.labelFa);
  const description = (item: AdminSetting): string =>
    locale === "en" ? item.descriptionEn : item.descriptionFa;

  function displayValue(item: AdminSetting, value: SettingValue): string {
    if (item.type === "boolean") return value === true ? m.admin.flagEnabled : m.admin.flagDisabled;
    if (item.type === "number") return formatNumber(Number(value), locale);
    const text = String(value);
    return text.length > 90 ? `${text.slice(0, 90)}…` : text;
  }

  function normalizedValue(item: AdminSetting, value: SettingValue): SettingValue {
    if (item.type === "number") return Math.trunc(Number(value));
    if (item.type === "boolean") return value === true;
    return String(value);
  }

  function settingProblem(item: AdminSetting, value: SettingValue): string | null {
    if (item.type !== "number") return null;
    const parsed = Math.trunc(Number(value));
    if (!Number.isFinite(parsed)) return m.admin.settingsInvalidNumber;
    if (item.min !== undefined && parsed < item.min) return m.admin.settingsInvalidNumber;
    if (item.max !== undefined && parsed > item.max) return m.admin.settingsInvalidNumber;
    return null;
  }

  const dirtyItems = items.filter((item) => draft[item.key] !== item.value);
  const dirtyCount = dirtyItems.length;

  useEffect(() => {
    if (dirtyCount === 0) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyCount]);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredItems = items.filter((item) => {
    if (onlyChanged && draft[item.key] === item.value) return false;
    if (!normalizedSearch) return true;
    return [item.key, item.labelFa, item.labelEn, item.descriptionFa, item.descriptionEn]
      .filter(Boolean)
      .some((text) => String(text).toLowerCase().includes(normalizedSearch));
  });
  const groups = [...SETTING_GROUP_ORDER, ...new Set(items.map((item) => item.group))]
    .filter((group, index, all) => all.indexOf(group) === index)
    .map((group) => ({ group, items: filteredItems.filter((item) => item.group === group) }))
    .filter((entry) => entry.items.length > 0);

  function resetAll() {
    setDraft(Object.fromEntries(items.map((item) => [item.key, item.value])));
    setConfirming(false);
    setReason("");
  }

  function openConfirm() {
    if (dirtyCount === 0) {
      setError(m.admin.settingsNoChanges);
      return;
    }
    const invalid = dirtyItems.find(
      (item) => settingProblem(item, draft[item.key] ?? item.value) !== null,
    );
    if (invalid) {
      setError(`${label(invalid)}: ${m.admin.settingsInvalidNumber}`);
      return;
    }
    setError(null);
    setConfirming(true);
  }

  async function saveAll() {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const targets = dirtyItems;
    if (targets.length === 0) return;
    setSaving(true);
    setError(null);
    setProgress({ done: 0, total: targets.length });
    const failed: string[] = [];
    for (const [index, item] of targets.entries()) {
      try {
        const updated = await apiFetch<AdminSetting>(
          `/admin/settings/${encodeURIComponent(item.key)}`,
          {
            method: "PATCH",
            headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
            body: { value: normalizedValue(item, draft[item.key] ?? item.value) },
          },
        );
        setItems((current) => current.map((entry) => (entry.key === updated.key ? updated : entry)));
        setDraft((current) => ({ ...current, [updated.key]: updated.value }));
      } catch {
        failed.push(label(item));
      }
      setProgress({ done: index + 1, total: targets.length });
    }
    setSaving(false);
    setProgress(null);
    if (failed.length > 0) {
      setError(
        m.admin.settingsPartialError
          .replace("{count}", formatNumber(failed.length, locale))
          .replace("{keys}", failed.join("، ")),
      );
      return;
    }
    setReason("");
    setConfirming(false);
    toast(m.admin.settingsSavedCount.replace("{count}", formatNumber(targets.length, locale)), "success");
  }

  if (loading) {
    return (
      <div className="max-w-3xl">
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-text">{m.admin.settingsTitle}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.settingsHint}</p>
        </div>
        {dirtyCount > 0 ? (
          <Badge tone="warning">
            {m.admin.settingsChangedCount.replace("{count}", formatNumber(dirtyCount, locale))}
          </Badge>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.admin.settingsSearchPlaceholder}
            aria-label={m.admin.settingsSearchPlaceholder}
            className="h-10 text-xs"
          />
        </div>
        <button
          type="button"
          aria-pressed={onlyChanged}
          onClick={() => setOnlyChanged((value) => !value)}
          className={cn(
            "min-h-11 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors sm:min-h-0 sm:px-3",
            onlyChanged
              ? "border-primary/30 bg-primary-soft text-text"
              : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
          )}
        >
          {`${m.admin.settingsOnlyChanged} (${formatNumber(dirtyCount, locale)})`}
        </button>
      </div>

      {error ? (
        <Alert
          tone="error"
          className="mt-3"
          action={
            items.length === 0 ? (
              <Button size="sm" variant="ghost" onClick={() => void load()}>
                {m.common.retry}
              </Button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      ) : null}

      {filteredItems.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">{m.admin.settingsNoResults}</p>
      ) : null}

      <div className="mt-4 flex flex-col gap-3">
        {groups.map(({ group, items: groupItems }) => {
          const groupDirty = groupItems.filter((item) => draft[item.key] !== item.value).length;
          // هنگام جستجو، فیلتر «تغییرکرده‌ها» یا وجود تغییر ذخیره‌نشده، گروه‌ها باز می‌مانند.
          const isOpen = Boolean(normalizedSearch) || onlyChanged || groupDirty > 0 || Boolean(openGroups[group]);
          return (
            <Card key={group}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenGroups((current) => ({ ...current, [group]: !current[group] }))}
                className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 text-start sm:min-h-0"
              >
                <span className="flex items-center gap-2 text-sm font-extrabold text-text">
                  <Icon
                    name="chevron"
                    size={14}
                    className={cn("text-text-muted transition-transform", isOpen && "-rotate-90")}
                  />
                  {m.admin.settingGroups[group as keyof typeof m.admin.settingGroups] ?? group}
                </span>
                <span className="flex items-center gap-1.5">
                  {groupDirty > 0 ? (
                    <Badge tone="warning">
                      {m.admin.settingsChangedCount.replace("{count}", formatNumber(groupDirty, locale))}
                    </Badge>
                  ) : null}
                  <Badge tone="neutral">{formatNumber(groupItems.length, locale)}</Badge>
                </span>
              </button>

              <div className={cn("mt-2 divide-y divide-border/60", !isOpen && "hidden")}>
                {groupItems.map((item) => {
                  const value = draft[item.key] ?? item.value;
                  const dirty = value !== item.value;
                  const problem = settingProblem(item, value);
                  return (
                    <div key={item.key} className="py-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-text">{label(item)}</p>
                          <p className="mt-0.5 text-[11px] leading-5 text-text-muted">
                            {description(item)}
                          </p>
                          <p dir="ltr" className="mt-0.5 font-mono text-[10px] text-text-muted/80">
                            {item.key}
                          </p>
                          {dirty ? (
                            <p className="mt-1 text-[11px] font-bold text-warning">
                              {m.admin.settingsDiff
                                .replace("{from}", displayValue(item, item.value))
                                .replace("{to}", displayValue(item, value))}
                            </p>
                          ) : null}
                          {problem ? (
                            <p className="mt-1 text-[11px] font-bold text-danger">{problem}</p>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {item.type === "boolean" ? (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={value === true}
                              aria-label={label(item)}
                              onClick={() =>
                                setDraft((current) => ({ ...current, [item.key]: !(current[item.key] ?? item.value) }))
                              }
                              className={cn(
                                "relative h-6 w-11 rounded-full transition-colors after:absolute after:-inset-3 after:content-['']",
                                value === true ? "bg-primary" : "bg-border",
                              )}
                            >
                              <span
                                className={cn(
                                  "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[inset-inline-start]",
                                  value === true ? "start-[22px]" : "start-0.5",
                                )}
                              />
                            </button>
                          ) : item.type === "number" ? (
                            <div className="w-32">
                              <Input
                                aria-label={label(item)}
                                type="number"
                                min={item.min ?? 0}
                                max={item.max ?? 1_000_000}
                                step={1}
                                dir="ltr"
                                value={String(value)}
                                onChange={(event) =>
                                  setDraft((current) => ({
                                    ...current,
                                    [item.key]: event.target.value === "" ? "" : Number(event.target.value),
                                  }))
                                }
                              />
                            </div>
                          ) : null}
                          {dirty ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setDraft((current) => ({ ...current, [item.key]: item.value }))
                              }
                            >
                              {m.admin.settingsReset}
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      {item.type === "text" ? (
                        <textarea
                          aria-label={label(item)}
                          dir={
                            item.key === "android_assetlinks_fingerprints" || item.key === "iap_product_map"
                              ? "ltr"
                              : undefined
                          }
                          rows={item.key === "android_assetlinks_fingerprints" ? 3 : 4}
                          maxLength={item.maxLength ?? 8000}
                          value={String(value)}
                          onChange={(event) =>
                            setDraft((current) => ({ ...current, [item.key]: event.target.value }))
                          }
                          className="mt-2 w-full rounded-md border border-border bg-bg px-3 py-2 font-mono text-xs text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>

      {confirming ? (
        <Card className="mt-4 border-primary/40">
          <CardTitle className="text-sm" as="h3">
            {m.admin.settingsConfirmTitle}
          </CardTitle>
          <p className="mt-1 text-[11px] leading-6 text-text-muted">{m.admin.settingsConfirmHint}</p>
          <ul className="mt-2 list-inside list-disc space-y-0.5 text-[11px] leading-6 text-text-muted">
            {dirtyItems.map((item) => (
              <li key={item.key}>
                {label(item)}: <b>{displayValue(item, item.value)}</b> →{" "}
                <b>{displayValue(item, draft[item.key] ?? item.value)}</b>
              </li>
            ))}
          </ul>
          <div className="mt-3 max-w-md">
            <Input
              label={m.admin.settingsReason}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={m.admin.flagReasonPlaceholder}
              maxLength={500}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" loading={saving} onClick={() => void saveAll()}>
              {progress
                ? m.admin.settingsSavingProgress
                    .replace("{done}", formatNumber(progress.done, locale))
                    .replace("{total}", formatNumber(progress.total, locale))
                : m.admin.settingsConfirmSave}
            </Button>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => setConfirming(false)}>
              {m.common.cancel}
            </Button>
          </div>
        </Card>
      ) : null}

      {dirtyCount > 0 && !confirming ? (
        <div className="sticky bottom-3 z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-primary/30 bg-surface p-3 shadow-lg">
          <span className="text-xs font-bold text-text">
            {m.admin.settingsChangedCount.replace("{count}", formatNumber(dirtyCount, locale))}
          </span>
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={resetAll}>
              {m.admin.settingsResetAll}
            </Button>
            <Button size="sm" onClick={openConfirm}>
              {m.admin.settingsSaveAll.replace("{count}", formatNumber(dirtyCount, locale))}
            </Button>
          </span>
        </div>
      ) : null}
    </div>
  );
}
