"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { run, AppError, type ActionResult } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";

export async function signIn(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const email = String(fd.get("email") ?? "").trim().toLowerCase();
    const password = String(fd.get("password") ?? "");
    const next = String(fd.get("next") ?? "");
    if (!email || !password) throw new AppError("Enter your email and password.");

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) throw new AppError("Incorrect email or password.");

    const [profile] = await db.select().from(users).where(eq(users.id, data.user.id)).limit(1);
    if (!profile || !profile.isActive) {
      await supabase.auth.signOut();
      throw new AppError("This account is not active on the Zenflo platform. Contact an Admin.");
    }
    // Only same-site paths are followed.
    const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
    return { ok: true, redirectTo: safeNext };
  });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
