"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Table, Td, Th } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { errorMessage, formatDate } from "@/lib/format";
import { useMessages, useLocale } from "@/lib/locale-context";
import type { PaymentCard } from "@/lib/types";

interface CardDraft {
  cardNumber: string;
  holderName: string;
  bankName: string;
  iban: string;
  sortOrder: string;
  active: boolean;
}

const EMPTY_DRAFT: CardDraft = {
  cardNumber: "",
  holderName: "",
  bankName: "",
  iban: "",
  sortOrder: "0",
  active: true,
};

function draftFromCard(card: PaymentCard): CardDraft {
  return {
    cardNumber: card.cardNumber,
    holderName: card.holderName,
    bankName: card.bankName ?? "",
    iban: card.iban ?? "",
    sortOrder: String(card.sortOrder),
    active: card.active,
  };
}

/** مدیریت کارت‌های کارت‌به‌کارت: افزودن چند کارت، ویرایش، فعال/غیرفعال و ترتیب نمایش. */
export function CardToCardPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [cards, setCards] = useState<PaymentCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PaymentCard | null>(null);
  const [draft, setDraft] = useState<CardDraft | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setCards(await apiFetch<PaymentCard[]>("/admin/payment-cards"));
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.paymentCardError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreate() {
    setEditing(null);
    setDraft({ ...EMPTY_DRAFT });
    setReason("");
    setError(null);
  }

  function openEdit(card: PaymentCard) {
    setEditing(card);
    setDraft(draftFromCard(card));
    setReason("");
    setError(null);
  }

  async function saveCard() {
    if (!draft) return;
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const digits = draft.cardNumber.replace(/[^\d]/g, "");
    if (digits.length !== 16 || draft.holderName.trim().length < 2) {
      setError(m.admin.paymentCardError);
      return;
    }
    const order = Number(draft.sortOrder);
    const body = {
      cardNumber: digits,
      holderName: draft.holderName.trim(),
      bankName: draft.bankName.trim() || null,
      iban: draft.iban.trim() || null,
      active: draft.active,
      sortOrder: Number.isFinite(order) && order >= 0 ? Math.trunc(order) : 0,
    };
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await apiFetch<PaymentCard>(`/admin/payment-cards/${editing.id}`, {
          method: "PATCH",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
          body,
        });
        toast(m.admin.paymentCardUpdated, "success");
      } else {
        await apiFetch<PaymentCard>("/admin/payment-cards", {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
          body,
        });
        toast(m.admin.paymentCardCreated, "success");
      }
      setEditing(null);
      setDraft(null);
      setReason("");
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.paymentCardError));
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(card: PaymentCard) {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    if (!window.confirm(m.admin.paymentCardDeactivateConfirm)) return;
    setBusyId(card.id);
    setError(null);
    try {
      await apiFetch<void>(`/admin/payment-cards/${card.id}`, {
        method: "DELETE",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
      });
      toast(m.admin.paymentCardDeactivated, "success");
      await load();
    } catch (actionError) {
      setError(errorMessage(actionError, m.admin.paymentCardError));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-text">{m.admin.paymentCardsTitle}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.paymentCardsHint}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" loading={loading} onClick={() => void load()}>
            <Icon name="refresh" size={14} />
            {m.admin.auditRefresh}
          </Button>
          <Button size="sm" onClick={openCreate}>
            {m.admin.paymentCardAdd}
          </Button>
        </div>
      </div>

      {editing || draft ? (
        <Card className="mt-4 max-w-2xl">
          <CardTitle as="h3" className="text-sm">
            {editing ? m.admin.paymentCardEdit : m.admin.paymentCardAdd}
          </CardTitle>
          <CardDescription>{m.admin.paymentCardsHint}</CardDescription>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Input
              label={m.admin.paymentCardNumber}
              value={draft?.cardNumber ?? ""}
              onChange={(event) => setDraft((current) => (current ? { ...current, cardNumber: event.target.value } : current))}
              inputMode="numeric"
              dir="ltr"
              maxLength={20}
            />
            <Input
              label={m.admin.paymentCardHolder}
              value={draft?.holderName ?? ""}
              onChange={(event) => setDraft((current) => (current ? { ...current, holderName: event.target.value } : current))}
              maxLength={80}
            />
            <Input
              label={m.admin.paymentCardBank}
              value={draft?.bankName ?? ""}
              onChange={(event) => setDraft((current) => (current ? { ...current, bankName: event.target.value } : current))}
              maxLength={80}
            />
            <Input
              label={m.admin.paymentCardIban}
              value={draft?.iban ?? ""}
              onChange={(event) => setDraft((current) => (current ? { ...current, iban: event.target.value } : current))}
              dir="ltr"
              maxLength={40}
            />
            <Input
              label={m.admin.paymentCardOrder}
              value={draft?.sortOrder ?? "0"}
              onChange={(event) => setDraft((current) => (current ? { ...current, sortOrder: event.target.value } : current))}
              inputMode="numeric"
              dir="ltr"
            />
            <label className="mt-6 flex items-center gap-2 text-xs font-semibold text-text">
              <input
                type="checkbox"
                checked={draft?.active ?? true}
                onChange={(event) => setDraft((current) => (current ? { ...current, active: event.target.checked } : current))}
                className="accent-primary"
              />
              {m.admin.paymentCardActive}
            </label>
            <div className="sm:col-span-2">
              <Input
                label={m.admin.paymentCardReason}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
              />
            </div>
          </div>
          {error ? (
            <Alert tone="error" className="mt-3">
              {error}
            </Alert>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" loading={saving} onClick={() => void saveCard()}>
              {editing ? m.admin.paymentCardSave : m.admin.paymentCardCreate}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(null);
                setDraft(null);
                setReason("");
                setError(null);
              }}
            >
              {m.common.cancel}
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="mt-3">
        <Input
          label={m.admin.paymentCardReason}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          className="max-w-xl"
        />
      </div>

      {error && !draft ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      <div className="mt-3">
        {loading ? (
          <Card>
            <SkeletonRows rows={3} />
          </Card>
        ) : cards.length === 0 ? (
          <EmptyState icon="credit" title={m.admin.paymentCardEmpty} />
        ) : (
          <Table caption={m.admin.paymentCardsTitle}>
            <thead>
              <tr>
                <Th>{m.admin.paymentCardNumber}</Th>
                <Th>{m.admin.paymentCardHolder}</Th>
                <Th>{m.admin.paymentCardBank}</Th>
                <Th>{m.admin.paymentCardOrder}</Th>
                <Th>{m.admin.paymentCardActive}</Th>
                <Th>{m.admin.actions}</Th>
              </tr>
            </thead>
            <tbody>
              {cards.map((card) => (
                <tr key={card.id}>
                  <Td>
                    <bdi dir="ltr" className="font-mono text-xs">
                      {card.cardNumber.replace(/(\d{4})(?=\d)/g, "$1 ")}
                    </bdi>
                  </Td>
                  <Td className="text-xs">{card.holderName}</Td>
                  <Td className="text-xs">{card.bankName ?? "—"}</Td>
                  <Td className="text-xs tabular-nums">{card.sortOrder}</Td>
                  <Td>
                    <Badge tone={card.active ? "success" : "neutral"}>
                      {card.active ? m.admin.paymentCardActive : m.admin.flagDisabled}
                    </Badge>
                    {card.createdAt ? (
                      <span className="mt-1 block text-[10px] text-text-muted">
                        {formatDate(card.createdAt, locale)}
                      </span>
                    ) : null}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(card)}>
                        {m.admin.paymentCardEdit}
                      </Button>
                      {card.active ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busyId === card.id}
                          onClick={() => void deactivate(card)}
                        >
                          {m.admin.paymentCardDeactivate}
                        </Button>
                      ) : null}
                    </div>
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
