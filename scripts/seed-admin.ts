// Creates the first Admin login. Run once: npm run seed:admin
import { createClient } from "@supabase/supabase-js";
import { closeDb, db } from "@/db";
import { users } from "@/db/schema";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const fullName = process.env.ADMIN_NAME?.trim() || "Admin";
  if (!email || !password) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env.local");
  if (password.length < 10) throw new Error("ADMIN_PASSWORD must be at least 10 characters");

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`Could not create the login: ${error?.message}`);

  await db
    .insert(users)
    .values({ id: data.user.id, email, fullName, role: "admin" })
    .onConflictDoUpdate({ target: users.id, set: { role: "admin", isActive: true } });
  console.log(`Admin created: ${email}. Remove ADMIN_PASSWORD from .env.local now.`);
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
