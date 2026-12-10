import { NextResponse } from "next/server";
import { z } from "zod";
import { AiError, askGemini } from "@/lib/ai/gemini";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "model"]), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(20),
  page: z.string().max(200).optional(),
});

// A small per-user limit keeps one person from using up the shared free quota.
const recent = new Map<string, number[]>();
function rateLimited(userId: string, max = 8, windowMs = 60_000) {
  const now = Date.now();
  const hits = (recent.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) return true;
  hits.push(now);
  recent.set(userId, hits);
  return false;
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Your session has expired. Please sign in again." }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (rateLimited(user.id)) return NextResponse.json({ error: "Too many questions in a minute. Please wait a moment." }, { status: 429 });

  try {
    const answer = await askGemini(user, parsed.data.messages, parsed.data.page);
    return NextResponse.json(answer);
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: 502 });
    console.error("[ai] chat failed", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
