import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { removeUser, updateUser } from "@/actions/admin";
import { AccessEditor } from "@/components/access-editor";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { db } from "@/db";
import { userPermissions, users } from "@/db/schema";
import { getSetting } from "@/lib/audit";
import { requireAdminPage } from "@/lib/auth";
import { ACTIONS, MODULES, SETTING_KEYS, type Action, type Module } from "@/lib/constants";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

const FIELD = { view: "canView", create: "canCreate", edit: "canEdit", export: "canExport" } as const;

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdminPage();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!u) notFound();
  const [perms, approverId] = await Promise.all([
    db.select().from(userPermissions).where(eq(userPermissions.userId, id)),
    getSetting(db, SETTING_KEYS.movementApproverUserId),
  ]);
  const grid = Object.fromEntries(
    MODULES.map((m) => {
      const row = perms.find((p) => p.module === m);
      return [m, Object.fromEntries(ACTIONS.map((a) => [a, row ? row[FIELD[a]] : false]))];
    }),
  ) as Record<Module, Record<Action, boolean>>;

  if (u.removedAt) {
    return (
      <div className="space-y-5">
        <PageHeader title={u.fullName} description={u.email.replace(/#removed-.*$/, "")} />
        <Card>
          <CardContent className="pt-5 text-sm">
            <p className="font-medium">This user was removed on {formatDateTime(u.removedAt)}.</p>
            <p className="mt-1 text-muted-foreground">
              Their login is deleted and they cannot sign in. The name is kept only so past movements, approvals and history still show who did what.
              To give this person access again, add them as a new user in User Management.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isSelf = u.id === me.id;
  const isApprover = approverId === u.id;

  return (
    <div className="space-y-5">
      <PageHeader title={u.fullName} description={u.email} />
      <ActionForm action={updateUser} confirm="Save this user's account and access?" className="space-y-5">
        <input type="hidden" name="userId" value={u.id} />
        <Card>
          <CardHeader>
            <CardTitle>Account</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Full name" required>
              <Input name="fullName" defaultValue={u.fullName} required />
            </Field>
            <label className="flex items-center gap-2 pt-7 text-sm">
              <input type="checkbox" name="isActive" defaultChecked={u.isActive} disabled={isSelf} className="h-4 w-4 accent-teal-600" />
              Active (can sign in)
              {isSelf ? <input type="hidden" name="isActive" value="on" /> : null}
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Access</CardTitle>
            <p className="text-sm text-muted-foreground">
              Choose the account type, then what a Normal User may do in each module. Approving vehicle movements is not a permission: only the single
              approver account chosen in Settings can do it.
            </p>
          </CardHeader>
          <AccessEditor initialRole={u.role} initial={grid} />
        </Card>
        <SubmitButton>Save user</SubmitButton>
      </ActionForm>

      {!isSelf ? (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="text-red-700">Remove user</CardTitle>
            <p className="text-sm text-muted-foreground">
              Deletes their login so they can never sign in, and removes all their access. Their name stays on past records (movements, approvals,
              history) so those still show who did what. To only pause access, untick Active instead.
            </p>
          </CardHeader>
          <CardContent>
            {isApprover ? (
              <p className="text-sm text-amber-800">This account is the movement approver. Choose another approver in Settings before removing it.</p>
            ) : (
              <ActionForm action={removeUser} confirm={`Remove ${u.fullName} (${u.email})? Their login is deleted and this cannot be undone.`}>
                <input type="hidden" name="userId" value={u.id} />
                <SubmitButton variant="destructive">Remove {u.fullName}</SubmitButton>
              </ActionForm>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
