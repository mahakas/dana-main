"use client";

import type { AdminTab } from "./panels/shared";
import { FamilyLinksPanel, RoleRequestsPanel, UsersPanel } from "./panels/UsersPanels";

export function UsersPanels({ tab }: { tab: AdminTab }) {
  return (
    <>
      {tab === "users" ? <UsersPanel /> : null}
      {tab === "roleRequests" ? <RoleRequestsPanel /> : null}
      {tab === "family" ? <FamilyLinksPanel /> : null}
    </>
  );
}
