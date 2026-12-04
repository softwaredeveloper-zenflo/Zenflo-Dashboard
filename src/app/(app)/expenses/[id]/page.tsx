import { eq } from "drizzle-orm";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { decideExpense } from "@/actions/expenses";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, DetailList, PageHeader, StatusBadge } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/form";
import { db } from "@/db";
import { expenses, users } from "@/db/schema";
import { requireExpensesPage } from "@/lib/auth";
import { formatDate, formatDateTime, formatInr } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ExpenseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireExpensesPage();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [row] = await db
    .select({ e: expenses, decidedByName: users.fullName })
    .from(expenses)
    .leftJoin(users, eq(users.id, expenses.decidedBy))
    .where(eq(expenses.id, id))
    .limit(1);
  if (!row) notFound();
  const e = row.e;
  const amount = e.amount !== null ? formatInr(e.amount) : null;

  return (
    <div className="space-y-5">
      <PageHeader title={amount ?? "Amount to check"} description={[e.category, e.city, e.hubName].filter(Boolean).join(" · ")}>
        <Link href="/expenses" className={buttonVariants({ variant: "outline" })}>
          All expenses
        </Link>
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Expense</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList
              items={[
                ["Status", <StatusBadge key="s" value={e.status} />],
                ["Amount", amount ?? <span key="a" className="text-amber-700">Typed as &quot;{e.amountText ?? ""}&quot;: check with the submitter</span>],
                ["Amount as typed", e.amountText],
                ["Date of expense", formatDate(e.expenseDate)],
                ["City", e.city],
                ["Hub", e.hubName],
                ["Category", e.category],
                ["Sub-type", e.subCategory],
                ["Area manager", e.amName],
                ["Submitted by", e.submitterEmail],
                ["Submitted at", formatDateTime(e.submittedAt)],
                ["Approval reference", e.approvalSubject],
                ["Notes", e.notes],
              ]}
            />
            <div className="mt-5 flex flex-wrap gap-2">
              {e.invoiceUrl ? (
                <a href={e.invoiceUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
                  Open invoice / bill <ExternalLink className="h-4 w-4" />
                </a>
              ) : (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">No invoice uploaded</span>
              )}
              {e.approvalImageUrl ? (
                <a href={e.approvalImageUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
                  Open approval proof <ExternalLink className="h-4 w-4" />
                </a>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {e.status !== "pending" ? (
              <div className="space-y-1 text-sm">
                <p>
                  <StatusBadge value={e.status} />{" "}
                  {e.decisionSource === "sheet" ? "in the Google Sheet" : row.decidedByName ? `by ${row.decidedByName}` : ""}
                </p>
                <p className="text-muted-foreground">{formatDateTime(e.decidedAt)}</p>
                {e.decisionNote ? <p className="rounded-md bg-muted px-3 py-2">{e.decisionNote}</p> : null}
              </div>
            ) : user.isExpenseApprover ? (
              <>
                <ActionForm action={decideExpense} confirm="Approve this expense?">
                  <input type="hidden" name="expenseId" value={e.id} />
                  <input type="hidden" name="decision" value="approved" />
                  <SubmitButton className="w-full">Approve</SubmitButton>
                </ActionForm>
                <ActionForm action={decideExpense} confirm="Reject this expense?" className="space-y-2 border-t border-border pt-4">
                  <input type="hidden" name="expenseId" value={e.id} />
                  <input type="hidden" name="decision" value="rejected" />
                  <Field label="Reason for rejecting" required>
                    <Textarea name="note" required placeholder="e.g. Invoice not readable, please resubmit" />
                  </Field>
                  <SubmitButton variant="destructive" className="w-full">
                    Reject
                  </SubmitButton>
                </ActionForm>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Waiting for the expense approver.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
