import { MousePointerClick, Sparkles } from "lucide-react";
import { redirect } from "next/navigation";
import { signIn } from "@/actions/session";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CityScene } from "@/components/city-scene";
import { Field, Input } from "@/components/ui/form";
import { Tilt } from "@/components/ui/motion";
import { BrandLogo, BrandMark } from "@/components/brand-logo";
import { getSessionUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  if (await getSessionUser()) redirect("/dashboard");
  return (
    <main className="relative min-h-screen overflow-hidden bg-[radial-gradient(120%_90%_at_50%_100%,#042f2e_0%,#050816_60%)] text-white">
      {/* Interactive 3D city (falls back to the gradient above without WebGL). */}
      <CityScene variant="night" className="absolute inset-0" />
      {/* Vignette so the text and card stay readable over the scene. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgb(5_8_22/0.75)_100%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-full bg-gradient-to-r from-[#050816]/80 via-[#050816]/20 to-transparent lg:w-2/3" />

      <div className="pointer-events-none relative z-10 mx-auto flex min-h-screen max-w-6xl flex-col items-center justify-center gap-10 p-4 lg:flex-row lg:justify-between lg:px-10">
        <div className="max-w-lg animate-rise text-center lg:text-left">
          <div className="pointer-events-auto mb-8 flex justify-center lg:justify-start">
            <BrandLogo light className="h-32 drop-shadow-[0_8px_24px_rgb(34_197_94/0.35)]" label="Zenflo Solutions" />
          </div>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-teal-300/30 bg-teal-400/10 px-3 py-1 text-xs font-medium tracking-wide text-teal-200 backdrop-blur">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-300 shadow-[0_0_10px_2px_rgb(94_234_212/0.8)]" />
            Fleet command · live
          </p>
          <h1 className="text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Every vehicle.
            <br />
            <span className="bg-gradient-to-r from-teal-200 via-cyan-300 to-indigo-400 bg-clip-text text-transparent">Every city. One view.</span>
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
            Vehicles, drivers, movements, service tickets and expenses for Zenflo Solutions, now with an AI analyst built in.
          </p>
          <div className="mt-6 hidden flex-wrap gap-3 text-xs text-slate-400 sm:flex lg:justify-start">
            <span className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 ring-1 ring-white/10 backdrop-blur">
              <MousePointerClick className="h-3.5 w-3.5 text-teal-300" aria-hidden /> Move to look around, click the city to fly there
            </span>
            <span className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 ring-1 ring-white/10 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-indigo-300" aria-hidden /> Type to speed up traffic
            </span>
          </div>
        </div>

        <div data-login-card className="pointer-events-auto w-full max-w-sm [perspective:1200px]">
          <Tilt className="login-card animate-rise rounded-3xl border border-white/25 bg-white/90 p-7 text-slate-900 shadow-[0_40px_100px_-20px_rgb(0_0_0/0.8),0_0_0_1px_rgb(94_234_212/0.15),inset_0_1px_0_rgb(255_255_255)] backdrop-blur-xl [animation-delay:120ms]">
            <div className="mb-7 flex items-center gap-3">
              <BrandMark className="h-10" label="Zenflo Solutions" />
              <div>
                <h2 className="text-lg font-semibold leading-tight">Zenflo Solutions</h2>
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
        </div>
      </div>
    </main>
  );
}
