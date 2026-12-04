import { ZodError } from "zod";

export type ActionResult =
  | { ok: true; redirectTo?: string; message?: string; data?: unknown }
  | { ok: false; error: string };

// Errors whose message is safe and useful to show to the user.
export class AppError extends Error {}

export async function run(fn: () => Promise<ActionResult | void>): Promise<ActionResult> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: e.message };
    if (e instanceof ZodError) {
      return { ok: false, error: e.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message).join("; ") };
    }
    const err = e as { code?: string; cause?: { code?: string } };
    const code = err?.code ?? err?.cause?.code;
    if (code === "23505") return { ok: false, error: "This conflicts with an existing record (duplicate value or an action already taken)." };
    if (code === "23503") return { ok: false, error: "This record is linked to other records and cannot be changed this way." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export function formObject(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") out[k] = v;
  return out;
}
