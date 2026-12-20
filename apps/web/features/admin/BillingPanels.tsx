"use client";

import type { AdminTab } from "./panels/shared";
import { CouponsPanel, OrdersPanel, PaymentsPanel, PlansPanel, RefundsPanel } from "./panels/BillingPanels";

export function BillingPanels({ tab }: { tab: AdminTab }) {
  return (
    <>
      {tab === "payments" ? <PaymentsPanel /> : null}
      {tab === "orders" ? <OrdersPanel /> : null}
      {tab === "refunds" ? <RefundsPanel /> : null}
      {tab === "plans" ? <PlansPanel /> : null}
      {tab === "coupons" ? <CouponsPanel /> : null}
    </>
  );
}
