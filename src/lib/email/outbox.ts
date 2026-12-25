import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import * as React from "react";
import { render } from "@react-email/render";
import nodemailer, { type Transporter } from "nodemailer";
import { Resend } from "resend";
import { db, type DbOrTx } from "@/db";
import { emailOutbox } from "@/db/schema";
import { LOGO_CID, LOGO_PNG_BASE64 } from "./logo";
import { NotificationEmail, type EmailPayload } from "./template";

const MAX_ATTEMPTS = 6;

export function appUrl(path: string): string {
  return `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;
}

// Call INSIDE the business transaction. The email row commits or rolls back
// with the record it describes, so no email exists for a change that failed.
// eventKey makes it idempotent: the same event can never queue twice.
export async function enqueueEmail(
  tx: DbOrTx,
  input: { eventKey: string; to: string; subject: string; payload: EmailPayload },
) {
  await tx
    .insert(emailOutbox)
    .values({ eventKey: input.eventKey, toEmail: input.to, subject: input.subject, payload: input.payload })
    .onConflictDoNothing({ target: emailOutbox.eventKey });
}

// Call AFTER the transaction has committed. Never throws: a mail failure must
// not undo or hide the saved record. Failed rows stay queued for retry.
export async function flushOutbox(limit = 25): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  try {
    // Release rows a crashed run left in "sending".
    await db
      .update(emailOutbox)
      .set({ status: "failed", lastError: "Send did not finish; will retry", updatedAt: new Date() })
      .where(and(eq(emailOutbox.status, "sending"), lt(emailOutbox.updatedAt, new Date(Date.now() - 10 * 60 * 1000))));

    const due = await db
      .select({ id: emailOutbox.id })
      .from(emailOutbox)
      .where(
        or(
          eq(emailOutbox.status, "pending"),
          and(eq(emailOutbox.status, "failed"), lt(emailOutbox.attempts, MAX_ATTEMPTS)),
        ),
      )
      .orderBy(emailOutbox.createdAt)
      .limit(limit);

    for (const { id } of due) {
      (await sendOne(id)) ? sent++ : failed++;
    }
  } catch (e) {
    console.error("flushOutbox failed", e);
  }
  return { sent, failed };
}

export async function sendOne(id: string): Promise<boolean> {
  // Claim the row; if another process already claimed it, do nothing.
  const [row] = await db
    .update(emailOutbox)
    .set({ status: "sending", attempts: sql`${emailOutbox.attempts} + 1`, updatedAt: new Date() })
    .where(and(eq(emailOutbox.id, id), inArray(emailOutbox.status, ["pending", "failed"])))
    .returning();
  if (!row) return false;

  try {
    const payload = row.payload as EmailPayload;
    const email = React.createElement(NotificationEmail, payload);
    const out = { to: row.toEmail, subject: row.subject, email, ref: row.eventKey, fromName: payload.fromName };
    const providerId = smtpConfigured() ? await sendViaSmtp(out) : await sendViaResend(out);
    await db
      .update(emailOutbox)
      .set({ status: "sent", sentAt: new Date(), providerId, lastError: null, updatedAt: new Date() })
      .where(eq(emailOutbox.id, id));
    return true;
  } catch (e) {
    await db
      .update(emailOutbox)
      .set({ status: "failed", lastError: e instanceof Error ? e.message : String(e), updatedAt: new Date() })
      .where(eq(emailOutbox.id, id));
    return false;
  }
}

// ----- Providers -----
// Gmail / Google Workspace SMTP is used when SMTP_USER + SMTP_PASSWORD are set
// (sends from the company's own Google mailbox; no extra DNS setup needed).
// Otherwise Resend, which needs a verified sending domain.

type Outgoing = { to: string; subject: string; email: React.ReactElement; ref: string; fromName?: string };

// Same sending address, shown under another name (e.g. "Zenflo Daily Report").
function withName(from: string, name?: string): string {
  if (!name) return from;
  const address = from.match(/<([^>]+)>/)?.[1] ?? from.trim();
  return `${name} <${address}>`;
}

function smtpConfigured() {
  return !!(process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

let transport: Transporter | null = null;
function smtp(): Transporter {
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD?.replace(/\s+/g, "") },
  });
  return transport;
}

async function sendViaSmtp({ to, subject, email, ref, fromName }: Outgoing): Promise<string | null> {
  // Gmail only sends as the signed-in mailbox (or its aliases).
  const from = withName(process.env.SMTP_FROM || `Zenflo Platform <${process.env.SMTP_USER}>`, fromName);
  const [html, text] = await Promise.all([render(email), render(email, { plainText: true })]);
  const info = await smtp().sendMail({
    from,
    to,
    subject,
    html,
    text,
    headers: { "X-Entity-Ref-ID": ref },
    attachments: [{ filename: "zenflo-logo.png", content: Buffer.from(LOGO_PNG_BASE64, "base64"), contentType: "image/png", cid: LOGO_CID }],
  });
  return info.messageId ?? null;
}

async function sendViaResend({ to, subject, email, ref, fromName }: Outgoing): Promise<string | null> {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    throw new Error("Email is not configured: set SMTP_USER + SMTP_PASSWORD (Gmail) or RESEND_API_KEY + EMAIL_FROM.");
  }
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send({
    from: withName(process.env.EMAIL_FROM, fromName),
    to,
    subject,
    react: email,
    headers: { "X-Entity-Ref-ID": ref },
    attachments: [{ filename: "zenflo-logo.png", content: LOGO_PNG_BASE64, contentType: "image/png", inlineContentId: LOGO_CID }],
  });
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}
