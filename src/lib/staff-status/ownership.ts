/**
 * Row-level ownership for Staff Absence entries.
 * Module permissions (view/add/edit/delete) still apply; these helpers add owner/admin gates.
 */

export type StaffStatusActor = {
  userId: string;
  isAdmin: boolean;
  canEditModule: boolean;
  canDeleteModule: boolean;
};

export function ownsStaffStatusEntry(actorUserId: string, createdBy: string | null | undefined): boolean {
  return !!actorUserId && !!createdBy && actorUserId === createdBy;
}

/** Edit own entry, or any entry if admin — and module edit must be granted. */
export function canEditStaffStatusEntry(actor: StaffStatusActor, createdBy: string | null | undefined): boolean {
  if (!actor.canEditModule) return false;
  if (actor.isAdmin) return true;
  return ownsStaffStatusEntry(actor.userId, createdBy);
}

/** Delete own entry, or any entry if admin — and module delete must be granted. */
export function canDeleteStaffStatusEntry(actor: StaffStatusActor, createdBy: string | null | undefined): boolean {
  if (!actor.canDeleteModule) return false;
  if (actor.isAdmin) return true;
  return ownsStaffStatusEntry(actor.userId, createdBy);
}
