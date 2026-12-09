export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

import { DashboardHeader } from "@/components/dashboard-header";
import { StaffStatusClientPage } from "@/components/staff-status-client-page";
import { emptyManpowerTotals } from "@/lib/staff-status/manpower";
import { can } from "@/lib/permissions/resolve";
import { guardPage } from "@/lib/permissions/server";
import { getManpowerConfig, listPlannedLeave, listStaffMaster, listStaffStatusEntries } from "./actions";

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default async function StaffStatusPage() {
  const access = await guardPage("staff_status");
  const date = todayIso();
  const [listed, manpower, planned, master] = await Promise.all([
    listStaffStatusEntries(date),
    getManpowerConfig(date),
    listPlannedLeave(),
    listStaffMaster(),
  ]);
  const entries = listed.success ? listed.entries : [];
  const totals = manpower.success ? manpower.totals : emptyManpowerTotals();
  const effectiveFrom = manpower.success ? manpower.effectiveFrom : null;
  const thresholds = manpower.success ? manpower.thresholds : {};
  const plannedLeave = planned.success ? planned.records : [];
  const staffMaster = master.success ? master.records : [];

  return (
    <div className="flex h-full flex-col">
      <DashboardHeader title="Staff Status" />
      <main className="flex flex-1 flex-col gap-4 overflow-auto p-4 lg:gap-6 lg:p-6">
        {!listed.success && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Could not load saved rows: {listed.error}. You can still enter new rows and save.
          </div>
        )}
        <StaffStatusClientPage
          initialDate={date}
          initialEntries={entries}
          initialManpower={totals}
          initialManpowerEffectiveFrom={effectiveFrom}
          initialThresholds={thresholds}
          initialPlannedLeave={plannedLeave}
          initialStaffMaster={staffMaster}
          currentUserId={access.userId}
          isAdmin={access.isAdmin}
          canAdd={can(access, "staff_status", "add")}
          canEdit={can(access, "staff_status", "edit")}
          canDelete={can(access, "staff_status", "delete")}
          canExport={can(access, "staff_status", "export")}
        />
      </main>
    </div>
  );
}
