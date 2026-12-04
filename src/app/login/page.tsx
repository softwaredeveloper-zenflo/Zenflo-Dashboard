import { redirect } from "next/navigation";
import { signIn } from "@/actions/session";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui/form";
import { Tilt } from "@/components/ui/motion";
import { getSessionUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  if (await getSessionUser()) redirect("/dashboard");
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[linear-gradient(160deg,#0f172a_0%,#0b1222_55%,#042f2e_100%)] p-4">
      {/* Drifting light. Blurred once, then only moved (GPU-composited). */}
      <div aria-hidden className="pointer-events-none absolute -left-32 -top-32 h-[28rem] w-[28rem] animate-float rounded-full bg-teal-500/30 blur-3xl" />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -right-24 h-[32rem] w-[32rem] animate-float rounded-full bg-indigo-500/25 blur-3xl [animation-delay:-4s]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.035)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />

      <Tilt className="w-full max-w-sm animate-rise rounded-2xl border border-white/60 bg-white/95 p-7 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6),inset_0_1px_0_rgb(255_255_255)]">
        <div className="mb-7 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal-300 via-teal-500 to-teal-700 text-lg font-black text-white shadow-[0_1px_0_rgb(255_255_255/0.5)_inset,0_-3px_0_rgb(0_0_0/0.25)_inset,0_8px_18px_-6px_rgb(var(--accent-500)/0.8)]">
            Z
          </span>
          <div>
            <h1 className="text-lg font-semibold leading-tight">Zenflo Solutions</h1>
            <p className="text-sm text-muted-foreground">Vehicle &amp; Driver Management</p>
          </div>
        </div>
        <ActionForm action={signIn} className="space-y-4">
          <input type="hidden" name="next" value={first(sp.next)} />
          <Field label="Email" required>
            <Input name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Password" required>
            <Input name="password" type="password" autoComplete="current-password" required />
          </Field>
          <SubmitButton className="w-full">Sign in</SubmitButton>
        </ActionForm>
        <p className="mt-4 text-xs text-muted-foreground">Accounts are created by an Admin. Contact your Admin if you cannot sign in.</p>
      </Tilt>
    </main>
  );
}
