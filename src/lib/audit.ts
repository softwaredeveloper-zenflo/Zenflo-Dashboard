import { eq, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { auditLogs, systemSettings } from "@/db/schema";

export async function audit(
  tx: DbOrTx,
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details?: Record<string, unknown>,
) {
  await tx.insert(auditLogs).values({ userId, action, entityType, entityId, details: details ?? null });
}

export async function getSetting(tx: DbOrTx, key: string): Promise<string | null> {
  const [row] = await tx.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
  return row?.value?.trim() ? row.value.trim() : null;
}

export async function getSettings(tx: DbOrTx, keys: string[]): Promise<Record<string, string | null>> {
  const rows = await tx.select().from(systemSettings).where(inArray(systemSettings.key, keys));
  const out: Record<string, string | null> = {};
  for (const k of keys) out[k] = rows.find((r) => r.key === k)?.value?.trim() || null;
  return out;
}

export async function setSetting(tx: DbOrTx, key: string, value: string | null) {
  await tx
    .insert(systemSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } });
}
