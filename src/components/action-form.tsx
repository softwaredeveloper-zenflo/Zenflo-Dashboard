"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/utils";
import { Button, type ButtonProps } from "./ui/button";

type Action = (fd: FormData) => Promise<ActionResult>;

const PendingContext = React.createContext(false);

// Wraps a Server Action: runs it, shows its error or success message,
// follows its redirect, and asks for confirmation first when `confirm` is set.
export function ActionForm({
  action,
  confirm,
  resetOnSuccess = false,
  className,
  children,
}: {
  action: Action;
  confirm?: string;
  resetOnSuccess?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [result, setResult] = React.useState<ActionResult | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    setResult(null);
    startTransition(async () => {
      const r = await action(fd);
      setResult(r);
      if (r.ok) {
        if (resetOnSuccess) form.reset();
        if (r.redirectTo) router.push(r.redirectTo);
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className={className} noValidate={false}>
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      <FormMessage result={result} />
    </form>
  );
}

export function FormMessage({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  if (!result.ok) {
    return (
      <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
        {result.error}
      </p>
    );
  }
  if (!result.message) return null;
  return (
    <p role="status" className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
      {result.message}
    </p>
  );
}

export function SubmitButton({ children, className, pending: pendingProp, ...props }: ButtonProps & { pending?: boolean }) {
  const pending = React.useContext(PendingContext) || !!pendingProp;
  return (
    <Button type="submit" disabled={pending || props.disabled} className={cn(className)} {...props}>
      {pending ? "Please wait..." : children}
    </Button>
  );
}

export function toFormData(values: Record<string, unknown>, extra?: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...values, ...extra })) fd.set(k, v === null || v === undefined ? "" : String(v));
  return fd;
}

// For React Hook Form screens: call the Server Action with validated values.
export function useActionSubmit(action: Action) {
  const router = useRouter();
  const [result, setResult] = React.useState<ActionResult | null>(null);
  async function submit(fd: FormData): Promise<ActionResult> {
    setResult(null);
    const r = await action(fd);
    setResult(r);
    if (r.ok) {
      if (r.redirectTo) router.push(r.redirectTo);
      router.refresh();
    }
    return r;
  }
  return { result, submit };
}
