"use client";

import type { AdminTab } from "./panels/shared";
import { CouponsPanel, OrdersPanel, PaymentsPanel, PlansPanel, RefundsPanel } from "./panels/BillingPanels";

export function BillingPanels({ tab, currentUserId }: { tab: AdminTab; currentUserId: string | null }) {
  return (
    <>
      {tab === "payments" ? <PaymentsPanel /> : null}
      {tab === "orders" ? <OrdersPanel /> : null}
      {tab === "refunds" ? <RefundsPanel currentUserId={currentUserId} /> : null}
      {tab === "plans" ? <PlansPanel /> : null}
      {tab === "coupons" ? <CouponsPanel /> : null}
    </>
  );
}
