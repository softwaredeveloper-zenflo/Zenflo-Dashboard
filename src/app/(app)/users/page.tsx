import { asc, isNotNull, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { createUser, removeUser, setUserActive } from "@/actions/admin";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { db } from "@/db";
import { userPermissions, users } from "@/db/schema";
import { getSetting } from "@/lib/audit";
import { requireAdminPage } from "@/lib/auth";
import { MODULES, SETTING_KEYS } from "@/lib/constants";
import { first, formatDate, type SearchParams } from "@/lib/utils";
import { Suspense } from "react";
import { UsersShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";
import { DownloadButton } from "@/components/download-button";

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdminPage();
  const showRemoved = first((await searchParams).removed) === "1";
  const [rows, access, approverId, [{ removedCount }]] = await Promise.all([
    db.select().from(users).where(showRemoved ? isNotNull(users.removedAt) : isNull(users.removedAt)).orderBy(asc(users.fullName)),
    db
      .select({ userId: userPermissions.userId, modules: sql<number>`count(*) filter (where ${userPermissions.canView})`.mapWith(Number) })
      .from(userPermissions)
      .groupBy(userPermissions.userId),
    getSetting(db, SETTING_KEYS.movementApproverUserId),
    db.select({ removedCount: sql<number>`count(*)`.mapWith(Number) }).from(users).where(isNotNull(users.removedAt)),
  ]);
  const modulesOf = new Map(access.map((a) => [a.userId, a.modules]));
  return (
    <div className="space-y-5">
      <PageHeader title="User Management" description="Two account types: Admin (full access) and Normal User (only what you tick for them).">
        <DownloadButton href="/users/export" params={{ removed: showRemoved ? "1" : "" }} />
      </PageHeader>
      <Card>
        <CardHeader>
          <CardTitle>Add user</CardTitle>
          <p className="text-sm text-muted-foreground">Share the temporary password with the person directly. A Normal User starts with no permissions; set them on the next screen.</p>
        </CardHeader>
        <CardContent>
          <ActionForm action={createUser} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Full name" required>
                <Input name="fullName" required />
              </Field>
              <Field label="Email" required>
                <Input name="email" type="email" required autoComplete="off" />
              </Field>
              <Field label="Account type" required>
                <Select name="role" defaultValue="user">
                  <option value="user">Normal User</option>
                  <option value="admin">Admin</option>
                </Select>
              </Field>
              <Field label="Temporary password" required hint="At least 10 characters">
                <Input name="password" type="password" required minLength={10} autoComplete="new-password" />
              </Field>
            </div>
            <SubmitButton>Create user</SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
      <Card>
        <div className="flex items-center justify-between gap-3 px-5 pt-4">
          <p className="text-sm font-medium">{showRemoved ? "Removed users" : `${rows.length} user(s)`}</p>
          {showRemoved ? (
            <Link href="/users" className="text-sm font-medium text-primary hover:underline">
              Back to current users
            </Link>
          ) : removedCount ? (
            <Link href="/users?removed=1" className="text-sm text-muted-foreground hover:text-primary hover:underline">
              Show removed ({removedCount})
            </Link>
          ) : null}
        </div>
        <Table className="mt-3">
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Email</Th>
              <Th>Account type</Th>
              <Th>Access</Th>
              <Th>Status</Th>
              <Th>{showRemoved ? "Removed" : "Created"}</Th>
              {showRemoved ? null : <Th className="text-right">Actions</Th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const isSelf = u.id === me.id;
              const isApprover = u.id === approverId;
              const modules = modulesOf.get(u.id) ?? 0;
              return (
                <tr key={u.id}>
                  <Td>
                    <Link href={`/users/${u.id}`} className="font-medium text-primary hover:underline">
                      {u.fullName}
                    </Link>
                    {isSelf ? <span className="ml-2 text-xs text-muted-foreground">(you)</span> : null}
                    {isApprover ? <Badge tone="blue" className="ml-2">Approver</Badge> : null}
                  </Td>
                  <Td>{u.email.replace(/#removed-.*$/, "")}</Td>
                  <Td>
                    <Badge tone={u.role === "admin" ? "violet" : "neutral"}>{u.role === "admin" ? "Admin" : "Normal User"}</Badge>
                  </Td>
                  <Td className="whitespace-nowrap text-sm">
                    {showRemoved ? "-" : u.role === "admin" ? "Full access" : modules ? `${modules} of ${MODULES.length} modules` : <span className="text-amber-700">No access yet</span>}
                  </Td>
                  <Td>
                    <StatusBadge value={u.removedAt ? "rejected" : u.isActive ? "active" : "inactive"} label={u.removedAt ? "Removed" : undefined} />
                  </Td>
                  <Td className="whitespace-nowrap">{formatDate(u.removedAt ?? u.createdAt)}</Td>
                  {showRemoved ? null : (
                    <Td>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Link href={`/users/${u.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                          Edit access
                        </Link>
                        {isSelf ? null : (
                          <>
                            <ActionForm
                              action={setUserActive}
                              confirm={u.isActive ? `Deactivate ${u.fullName}? They will not be able to sign in until reactivated.` : undefined}
                            >
                              <input type="hidden" name="userId" value={u.id} />
                              <input type="hidden" name="active" value={u.isActive ? "0" : "1"} />
                              <SubmitButton variant="outline" size="sm" disabled={u.isActive && isApprover} title={u.isActive && isApprover ? "Choose another approver in Settings first" : undefined}>
                                {u.isActive ? "Deactivate" : "Activate"}
                              </SubmitButton>
                            </ActionForm>
                            <ActionForm action={removeUser} confirm={`Remove ${u.fullName} (${u.email})? Their login is deleted and this cannot be undone.`}>
                              <input type="hidden" name="userId" value={u.id} />
                              <SubmitButton variant="destructive" size="sm" disabled={isApprover} title={isApprover ? "Choose another approver in Settings first" : undefined}>
                                Remove
                              </SubmitButton>
                            </ActionForm>
                          </>
                        )}
                      </div>
                    </Td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <UsersShowcase />
      </Suspense>
    </div>
  );
}
