// `npm run dev`: starts the Next.js dev server, then compiles every app page in
// the background so the first click on each sidebar item does not wait for a
// compile. Dev-only; production builds compile everything ahead of time.
//
// The warm-up requests carry a dummy (unsigned) session cookie only so the
// middleware lets them through to the page, which is what triggers the
// compile. Each page then verifies the user with Supabase, rejects the dummy
// session and redirects to /login: no data is read or returned.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: the app itself will report what is missing.
}

const DUMMY_ID = "00000000-0000-0000-0000-000000000000";

// Sidebar pages first (most used), then the sub-pages reached from them.
const ROUTES = [
  "/login",
  "/dashboard",
  "/vehicles",
  "/drivers",
  "/assignments",
  "/movements",
  "/approvals",
  "/tickets",
  "/reports",
  "/users",
  "/settings",
  "/vehicles/new",
  "/vehicles/import",
  `/vehicles/${DUMMY_ID}`,
  `/vehicles/${DUMMY_ID}/edit`,
  "/drivers/new",
  `/drivers/${DUMMY_ID}`,
  `/drivers/${DUMMY_ID}/edit`,
  "/movements/new",
  `/movements/${DUMMY_ID}`,
  `/tickets/${DUMMY_ID}`,
  "/tickets/sync",
  `/users/${DUMMY_ID}`,
  "/settings/emails",
  "/settings/audit",
  "/no-access",
];

const next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--turbopack", ...process.argv.slice(2)], {
  stdio: ["inherit", "pipe", "inherit"],
  env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? "1" },
});
next.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => next.kill(sig));

// If 3000 is taken, Next picks another port: read the one it actually reports
// ("- Local: http://localhost:3001") so the warm-up hits this server, not another.
let reportedBase = null;
next.stdout.on("data", (chunk) => {
  process.stdout.write(chunk);
  if (!reportedBase) {
    const m = chunk.toString().replace(/\x1b\[[0-9;]*m/g, "").match(/Local:\s+(http:\/\/localhost:\d+)/);
    if (m) reportedBase = m[1];
  }
});

function dummyCookie() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return "";
  const ref = new URL(url).hostname.split(".")[0];
  const b64u = (s) => Buffer.from(s).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [b64u('{"alg":"HS256","typ":"JWT"}'), b64u(JSON.stringify({ sub: DUMMY_ID, exp })), "warmup"].join(".");
  const session = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "warmup", user: { id: DUMMY_ID } };
  return `sb-${ref}-auth-token=base64-${b64u(JSON.stringify(session))}`;
}

async function waitForServer() {
  for (let i = 0; i < 240; i++) {
    if (!reportedBase) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    try {
      await fetch(`${reportedBase}/login`, { redirect: "manual" }).then((r) => r.arrayBuffer());
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return false;
}

async function warm() {
  if (!(await waitForServer())) return;
  const cookie = dummyCookie();
  const started = Date.now();
  const queue = [...ROUTES];
  // Two at a time: fast enough, without starving the pages you open meanwhile.
  await Promise.all(
    [0, 1].map(async () => {
      for (let route; (route = queue.shift()); ) {
        try {
          await fetch(reportedBase + route, { headers: { cookie }, redirect: "manual" }).then((r) => r.arrayBuffer());
        } catch {
          // Server stopped or the page failed to compile; the dev overlay will show it.
        }
      }
    }),
  );
  console.log(`\n ✓ Warm-up: ${ROUTES.length} pages compiled in ${((Date.now() - started) / 1000).toFixed(1)}s\n`);
}

// Locally there is no Vercel Cron, so this script runs the Google Sheet
// vehicle sync itself: once after start-up, then every 15 minutes.
const SYNC_EVERY_MS = 15 * 60 * 1000;
// Google Sheet syncs: vehicles (GOOGLE_SHEET_ID) and Service Request Form
// responses (TICKETS_SHEET_ID) and Zenflo Expense form responses (EXPENSES_SHEET_ID).
async function runSync(label, path, envKey) {
  if (!reportedBase || !process.env.CRON_SECRET || !process.env[envKey]) return;
  try {
    const res = await fetch(`${reportedBase}${path}`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    const r = await res.json();
    const time = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    console.log(
      r.ok
        ? ` ✓ ${label} sync ${time}: ${r.inserted} new, ${r.updated} updated, ${r.unchanged} unchanged${r.issues ? `, ${r.issues} need review` : ""}`
        : ` ✗ ${label} sync ${time}: ${r.error ?? res.status}`,
    );
  } catch {
    // Server restarting; the next run will catch up.
  }
}
async function sheetSync() {
  await runSync("Vehicle sheet", "/api/cron/vehicle-sync", "GOOGLE_SHEET_ID");
  await runSync("Ticket form", "/api/cron/ticket-sync", "TICKETS_SHEET_ID");
  await runSync("Leasing ticket form", "/api/cron/leasing-ticket-sync", "LEASING_TICKETS_SHEET_ID");
  await runSync("Expense form", "/api/cron/expense-sync", "EXPENSES_SHEET_ID");
  await runSync("Driver sheet", "/api/cron/driver-sync", "DRIVER_SHEET_ID");
}

// End-of-day team report: the route itself decides whether it is time (the
// hour set in Settings) and sends it only once a day. Logged only when sent.
async function dailyReport() {
  if (!reportedBase || !process.env.CRON_SECRET) return;
  try {
    const res = await fetch(`${reportedBase}/api/cron/daily-report`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    const r = await res.json();
    if (r.skipped) return;
    console.log(r.ok ? ` ✓ Daily report ${r.day}: sent to ${r.sent} of ${r.queued}${r.failed ? ` (${r.failed} failed, will retry)` : ""}` : ` ✗ Daily report: ${r.error ?? res.status}`);
  } catch {
    // Server restarting; the next check will catch up.
  }
}

warm().then(() => {
  sheetSync().then(dailyReport);
  setInterval(() => sheetSync().then(dailyReport), SYNC_EVERY_MS).unref();
});
