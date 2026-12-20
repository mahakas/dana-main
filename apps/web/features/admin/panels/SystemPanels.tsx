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

export function FlagsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const { toast } = useToast();
  const [key, setKey] = useState("");
  const [flag, setFlag] = useState<FeatureFlag | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <Card className="mt-4">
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


export function TeamPanel({ canManage, currentUserId }: { canManage: boolean; currentUserId: string | null }) {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<AdminRole>("support");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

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

  async function saveMember() {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    if (!userId.trim()) {
      setError(m.admin.teamError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch<AdminTeamMember>("/admin/team", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: { userId: userId.trim(), role },
      });
      setUserId("");
      setReason("");
      toast(m.admin.teamSaved, "success");
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.teamError));
    } finally {
      setSaving(false);
    }
  }

  async function revoke(member: AdminTeamMember) {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setRevokingId(member.userId);
    setError(null);
    try {
      await apiFetch<void>(`/admin/team/${member.userId}/revoke`, {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
      });
      setReason("");
      toast(m.admin.teamRevoked, "success");
      await load();
    } catch (revokeError) {
      setError(errorMessage(revokeError, m.admin.teamError));
    } finally {
      setRevokingId(null);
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

  return (
    <div>
      <h2 className="text-base font-extrabold text-text">{m.admin.teamTitle}</h2>
      <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.teamHint}</p>

      <Card className="mt-4 max-w-xl">
        <div className="flex flex-col gap-3">
          <Input
            label={m.admin.teamUserId}
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            dir="ltr"
            placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
          />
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
          <div className="flex justify-end">
            <Button loading={saving} onClick={() => void saveMember()}>
              {m.admin.teamAdd}
            </Button>
          </div>
        </div>
      </Card>

      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      <div className="mt-4">
        {items.length === 0 ? (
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
              {items.map((member) => (
                <tr key={member.userId}>
                  <Td className="font-bold">{member.name ?? "—"}</Td>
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
                  <Td className="text-xs text-text-muted">{formatDate(member.createdAt, locale)}</Td>
                  <Td>
                    {member.active && member.userId !== currentUserId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={revokingId === member.userId}
                        onClick={() => void revoke(member)}
                      >
                        {m.admin.teamRevoke}
                      </Button>
                    ) : (
                      <span className="text-xs text-text-muted">—</span>
                    )}
                  </Td>
                </tr>
              ))}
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

  return (
    <div className="max-w-2xl">
      <h2 className="text-base font-extrabold text-text">{m.admin.settingsTitle}</h2>
      <p className="mt-1 text-xs leading-6 text-text-muted">{m.admin.settingsHint}</p>

      <div className="mt-4">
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
        {items.map((item) => {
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

