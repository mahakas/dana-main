"use client";

import type { AdminTab } from "./panels/shared";
import { FlagsPanel, SettingsPanel, TeamPanel } from "./panels/SystemPanels";

export function SystemPanels({
  tab,
  canManageTeam,
  currentUserId,
}: {
  tab: AdminTab;
  canManageTeam: boolean;
  currentUserId: string | null;
}) {
  return (
    <>
      {tab === "flags" ? <FlagsPanel /> : null}
      {tab === "settings" ? <SettingsPanel /> : null}
      {tab === "team" ? <TeamPanel canManage={canManageTeam} currentUserId={currentUserId} /> : null}
    </>
  );
}
