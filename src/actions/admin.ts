"use server";

import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, type DbOrTx } from "@/db";
import { cities, emailOutbox, hubs, userPermissions, users } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit, getSetting, setSetting } from "@/lib/audit";
import { authorizeAdmin } from "@/lib/auth";
import { HUB_TYPES, HUB_TYPE_LABEL, MODULES, SETTING_KEYS, pick } from "@/lib/constants";
import { flushOutbox } from "@/lib/email/outbox";
import { createServiceClient } from "@/lib/supabase/server";
import { emailOrBlank, userCreateSchema } from "@/lib/validation";

// ---------- Users ----------

export async function createUser(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const v = userCreateSchema.parse(formObject(fd));
    const [taken] = await db.select({ id: users.id, removedAt: users.removedAt }).from(users).where(eq(users.email, v.email)).limit(1);
    if (taken && !taken.removedAt) throw new AppError("A user with this email already exists.");
    if (taken) {
      // A removed person is being added back: keep the old profile (it is still
      // named on past records) under a renamed email so the address is free.
      await db.update(users).set({ email: `${v.email}#removed-${taken.id.slice(0, 8)}` }).where(eq(users.id, taken.id));
    }
    const supabase = createServiceClient();
    const { data, error } = await supabase.auth.admin.createUser({ email: v.email, password: v.password, email_confirm: true });
    if (error || !data.user) throw new AppError(`Could not create the login: ${error?.message ?? "unknown error"}`);
    try {
      await db.transaction(async (tx) => {
        await tx.insert(users).values({ id: data.user.id, email: v.email, fullName: v.fullName, role: v.role });
        await audit(tx, admin.id, "user.create", "user", data.user.id, { email: v.email, role: v.role });
      });
    } catch (e) {
      await supabase.auth.admin.deleteUser(data.user.id); // do not leave a login without a profile
      throw e;
    }
    revalidatePath("/users");
    return { ok: true, redirectTo: `/users/${data.user.id}` };
  });
}

export async function updateUser(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const id = String(fd.get("userId") ?? "");
    const role = pick(fd.get("role"), ["admin", "user"] as const);
    const isActive = fd.get("isActive") === "on";
    const fullName = String(fd.get("fullName") ?? "").trim();
    if (!role || !fullName) throw new AppError("Name and account type are required.");
    if (id === admin.id && (!isActive || role !== "admin")) {
      throw new AppError("You cannot deactivate or demote your own account.");
    }
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      if (!before) throw new AppError("User not found.");
      if (before.removedAt) throw new AppError("This user has been removed. Add them again as a new user if needed.");
      if (before.role === "admin" && (role !== "admin" || !isActive)) await assertAnotherAdmin(tx, id);
      if (!isActive) await assertNotApprover(tx, id, "deactivating");
      await tx.update(users).set({ role, isActive, fullName }).where(eq(users.id, id));

      // Replace the permission grid with exactly what was ticked.
      await tx.delete(userPermissions).where(eq(userPermissions.userId, id));
      const rows = MODULES.map((module) => ({
        userId: id,
        module,
        canView: fd.get(`perm:${module}:view`) === "on",
        canCreate: fd.get(`perm:${module}:create`) === "on",
        canEdit: fd.get(`perm:${module}:edit`) === "on",
        canExport: fd.get(`perm:${module}:export`) === "on",
      })).filter((r) => r.canView || r.canCreate || r.canEdit || r.canExport);
      if (role === "user" && rows.length) await tx.insert(userPermissions).values(rows);
      await audit(tx, admin.id, "user.permissions_change", "user", id, {
        role: { from: before.role, to: role },
        isActive: { from: before.isActive, to: isActive },
        permissions: role === "user" ? rows.map(({ userId: _u, ...r }) => r) : "admin: full access",
      });
    });
    revalidatePath("/users");
    revalidatePath(`/users/${id}`);
    return { ok: true, message: "User saved." };
  });
}

// ---------- Settings ----------

export async function saveSettings(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const approverUserId = String(fd.get("movementApproverUserId") ?? "").trim();
    const approverEmail = emailOrBlank.parse(String(fd.get("movementApproverEmail") ?? ""));
    const serviceEmail = emailOrBlank.parse(String(fd.get("serviceManagerEmail") ?? ""));
    const expenseApproverUserId = String(fd.get("expenseApproverUserId") ?? "").trim();
    const expenseApproverEmail = emailOrBlank.parse(String(fd.get("expenseApproverEmail") ?? ""));
    await db.transaction(async (tx) => {
      if (approverUserId) {
        const [u] = await tx.select().from(users).where(and(eq(users.id, approverUserId), eq(users.isActive, true))).limit(1);
        if (!u) throw new AppError("The selected approver account does not exist or is inactive.");
      }
      await setSetting(tx, SETTING_KEYS.movementApproverUserId, approverUserId || null);
      await setSetting(tx, SETTING_KEYS.movementApproverEmail, approverEmail || null);
      await setSetting(tx, SETTING_KEYS.serviceManagerEmail, serviceEmail || null);
      if (expenseApproverUserId) {
        const [u] = await tx.select().from(users).where(and(eq(users.id, expenseApproverUserId), eq(users.isActive, true))).limit(1);
        if (!u) throw new AppError("The selected expense approver account does not exist or is inactive.");
      }
      await setSetting(tx, SETTING_KEYS.expenseApproverUserId, expenseApproverUserId || null);
      await setSetting(tx, SETTING_KEYS.expenseApproverEmail, expenseApproverEmail || null);
      await audit(tx, admin.id, "settings.update", "system_settings", null, {
        movementApproverUserId: approverUserId || null,
        movementApproverEmail: approverEmail || null,
        serviceManagerEmail: serviceEmail || null,
        expenseApproverUserId: expenseApproverUserId || null,
        expenseApproverEmail: expenseApproverEmail || null,
      });
    });
    revalidatePath("/settings");
    return { ok: true, message: "Settings saved." };
  });
}

export async function addCity(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const name = String(fd.get("name") ?? "").trim();
    if (!name) throw new AppError("City name is required.");
    await db.transaction(async (tx) => {
      const [row] = await tx.insert(cities).values({ name }).returning({ id: cities.id });
      await audit(tx, admin.id, "city.create", "city", row.id, { name });
    });
    revalidatePath("/settings");
    return { ok: true, message: `City "${name}" added.` };
  });
}

export async function addHub(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const cityId = String(fd.get("cityId") ?? "");
    const name = String(fd.get("name") ?? "").trim();
    const hubType = pick(fd.get("hubType"), HUB_TYPES) ?? "hub";
    if (!cityId || !name) throw new AppError("City and hub name are required.");
    await db.transaction(async (tx) => {
      const [row] = await tx.insert(hubs).values({ cityId, name, hubType }).returning({ id: hubs.id });
      await audit(tx, admin.id, "hub.create", "hub", row.id, { name, cityId, hubType });
    });
    revalidatePath("/settings");
    return { ok: true, message: `Hub "${name}" added.` };
  });
}

// Change a hub's type (e.g. mark it as a Mega hub). The type decides which
// movement types can start or end there. Vehicle sheet syncs never overwrite it.
export async function setHubType(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const hubId = String(fd.get("hubId") ?? "");
    const hubType = pick(fd.get("hubType"), HUB_TYPES);
    if (!/^[0-9a-f-]{36}$/i.test(hubId) || !hubType) throw new AppError("Choose a hub type.");
    const name = await db.transaction(async (tx) => {
      const [before] = await tx.select({ name: hubs.name, hubType: hubs.hubType }).from(hubs).where(eq(hubs.id, hubId)).limit(1);
      if (!before) throw new AppError("Hub not found.");
      if (before.hubType === hubType) return before.name;
      await tx.update(hubs).set({ hubType }).where(eq(hubs.id, hubId));
      await audit(tx, admin.id, "hub.type", "hub", hubId, { from: before.hubType, to: hubType });
      return before.name;
    });
    revalidatePath("/settings");
    revalidatePath("/movements/new");
    return { ok: true, message: `"${name}" is now: ${HUB_TYPE_LABEL[hubType]}.` };
  });
}

export async function retryEmail(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const id = String(fd.get("emailId") ?? "");
    const [row] = await db
      .update(emailOutbox)
      .set({ status: "pending", attempts: 0, lastError: null, updatedAt: new Date() })
      .where(and(eq(emailOutbox.id, id), eq(emailOutbox.status, "failed")))
      .returning({ id: emailOutbox.id });
    if (!row) throw new AppError("Only failed emails can be retried.");
    await audit(db, admin.id, "email.retry", "email_outbox", id);
    const { sent } = await flushOutbox();
    revalidatePath("/settings/emails");
    return { ok: true, message: sent ? "Email sent." : "Retry queued; delivery failed again. See the error in the log." };
  });
}

// ---------- Remove / activate users ----------

async function assertAnotherAdmin(tx: DbOrTx, exceptId: string) {
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.isActive, true), isNull(users.removedAt), ne(users.id, exceptId)));
  if (n === 0) throw new AppError("This is the only active Admin. Make another user an Admin first.");
}

async function assertNotApprover(tx: DbOrTx, id: string, doing: string) {
  if ((await getSetting(tx, SETTING_KEYS.movementApproverUserId)) === id) {
    throw new AppError(`This account is the movement approver. Choose another approver in Settings before ${doing} it.`);
  }
  if ((await getSetting(tx, SETTING_KEYS.expenseApproverUserId)) === id) {
    throw new AppError(`This account is the expense approver. Choose another approver in Settings before ${doing} it.`);
  }
}

// Quick Activate / Deactivate from the user list. Inactive users cannot sign
// in but keep their permissions, so reactivating restores their access.
export async function setUserActive(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const id = String(fd.get("userId") ?? "");
    const isActive = fd.get("active") === "1";
    if (id === admin.id) throw new AppError("You cannot deactivate your own account.");
    await db.transaction(async (tx) => {
      const [u] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      if (!u || u.removedAt) throw new AppError("User not found.");
      if (!isActive) {
        await assertNotApprover(tx, id, "deactivating");
        if (u.role === "admin") await assertAnotherAdmin(tx, id);
      }
      await tx.update(users).set({ isActive }).where(eq(users.id, id));
      await audit(tx, admin.id, isActive ? "user.activate" : "user.deactivate", "user", id, { email: u.email });
    });
    revalidatePath("/users");
    revalidatePath(`/users/${id}`);
    return { ok: true, message: isActive ? "User activated." : "User deactivated. They can no longer sign in." };
  });
}

export async function removeUser(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const id = String(fd.get("userId") ?? "");
    if (id === admin.id) throw new AppError("You cannot remove your own account.");

    const outcome = await db.transaction(async (tx) => {
      const [u] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      if (!u || u.removedAt) throw new AppError("User not found.");
      await assertNotApprover(tx, id, "removing");
      if (u.role === "admin") await assertAnotherAdmin(tx, id);

      const used = await hasActivity(tx, id);
      await tx.delete(userPermissions).where(eq(userPermissions.userId, id));
      if (used) {
        await tx.update(users).set({ isActive: false, removedAt: new Date() }).where(eq(users.id, id));
      } else {
        await tx.delete(users).where(eq(users.id, id));
      }
      await audit(tx, admin.id, "user.remove", "user", used ? id : null, { email: u.email, fullName: u.fullName, keptForHistory: used });
      return { email: u.email, used };
    });

    // Delete the login last: if this fails the profile is already inactive,
    // so the person still cannot sign in.
    const { error } = await createServiceClient().auth.admin.deleteUser(id);
    if (error && !/not.?found/i.test(error.message)) {
      throw new AppError(`${outcome.email} was removed from the platform, but deleting the login failed (${error.message}). They cannot sign in; try again later to clean it up.`);
    }
    revalidatePath("/users");
    return { ok: true, redirectTo: "/users", message: `${outcome.email} was removed.` };
  });
}

// Every table that can name a user. A user named nowhere is deleted outright;
// otherwise the profile is kept (marked removed) so history stays readable.
async function hasActivity(tx: DbOrTx, id: string): Promise<boolean> {
  const rows = await tx.execute<{ used: boolean }>(sql`
    select (
      exists(select 1 from vehicle_status_history where changed_by = ${id}) or
      exists(select 1 from service_ticket_history where changed_by = ${id}) or
      exists(select 1 from driver_status_history where changed_by = ${id}) or
      exists(select 1 from vehicle_assignments where assigned_by = ${id} or unassigned_by = ${id}) or
      exists(select 1 from vehicle_movements where requested_by = ${id} or dispatched_by = ${id} or arrived_by = ${id}) or
      exists(select 1 from movement_approvals where approver_id = ${id}) or
      exists(select 1 from audit_logs where user_id = ${id})
    ) as used`);
  return !!rows[0]?.used;
}
