// Gemini (Google AI Studio, free tier works) with function calling. The model
// answers questions by calling the read-only tools in ./tools; it gets only
// the tool results, never raw database access.
//
// Reliability: every request walks a ranked list of models (see ./models) and
// moves to the next one on any model-level failure. If no model can answer in
// time, the user still gets the live figures from the tools, without AI.
import type { SessionUser } from "@/lib/auth";
import { istDay } from "@/lib/reports/daily";
import { classify, FatalAiError, markBad, markGood, ModelError, modelOrder } from "./models";
import { declarations, runTool, toolsFor } from "./tools";

export type ChatTurn = { role: "user" | "model"; text: string };
export type AiAnswer = { text: string; tools: string[]; model: string | null };

// Parts are passed back exactly as received (thoughtSignature etc. included).
type Part = { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; functionResponse?: { name: string; response: unknown }; [k: string]: unknown };
type Content = { role: "user" | "model"; parts: Part[] };
type Reply = { candidates?: { content?: Content; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };

const API = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_ROUNDS = 6;
const BUDGET_MS = 50_000; // stays under the route's 60 s limit

export class AiError extends Error {}

function systemPrompt(user: SessionUser, page?: string) {
  return [
    "You are Zenflo AI, the analyst inside the Zenflo Solutions vehicle and driver management platform (electric 2-wheelers and 3-wheelers across Indian cities).",
    `Today is ${istDay()} (India time). The user is ${user.fullName}${page ? `, currently on the app page "${page}" (use it as context for vague questions like "these" or "here")` : ""}.`,
    "Always get numbers by calling the tools: never guess or invent figures, names or records. If no tool covers the question, or the tools return nothing, say so plainly.",
    "Some modules may be missing from your tools because this user has no permission for them; if asked about one, say they need access from an Admin.",
    "Answer concisely in Markdown: a one-line direct answer first, then short bullet points or a small table when useful. Use Indian number formatting (1,23,456) and ₹ for money.",
    "Terms: Deployed = on the road with a client; Idle = parked; Fit/Unfit = vehicle condition; Renting/Leasing = business model; movement = transfer of a vehicle between hubs.",
  ].join("\n");
}

async function call(model: string, key: string, body: unknown, timeoutMs: number): Promise<Reply> {
  let res: Response;
  try {
    res = await fetch(`${API}/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new ModelError(model, "busy", `network/timeout: ${(e as Error).message}`);
  }
  if (res.ok) return res.json();
  const detail = await res.text().catch(() => "");
  throw classify(model, res.status, detail);
}

export async function askGemini(user: SessionUser, history: ChatTurn[], page?: string): Promise<AiAnswer> {
  const tools = toolsFor(user);
  const question = history.at(-1)?.text ?? "";
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fallback(user, question, tools, "AI is not set up yet (GEMINI_API_KEY is missing)");

  const started = Date.now();
  const left = () => BUDGET_MS - (Date.now() - started);
  const contents: Content[] = history.map((t) => ({ role: t.role, parts: [{ text: t.text }] }));
  const used: string[] = [];
  let order = await modelOrder(key);
  let tried = 0;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt(user, page) }] },
      contents,
      ...(tools.length ? { tools: [{ functionDeclarations: declarations(tools) }] } : {}),
      generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
    };

    // Walk the models until one answers this round.
    let data: Reply | null = null;
    let model = "";
    while (!data) {
      model = order[0];
      if (!model || left() < 3000) return fallback(user, question, tools, "every AI model is busy or over its free quota right now");
      try {
        tried++;
        data = await call(model, key, body, Math.min(25_000, left() - 1000));
        const parts = data.candidates?.[0]?.content?.parts ?? [];
        const finish = data.candidates?.[0]?.finishReason ?? data.promptFeedback?.blockReason;
        if (!parts.length) {
          if (finish && /SAFETY|BLOCK|PROHIBITED|RECITATION|SPII/i.test(finish)) {
            return { text: "I can't answer that one. Try asking about vehicles, drivers, movements, tickets or expenses.", tools: used, model };
          }
          throw new ModelError(model, "bad", `empty reply (${finish ?? "no reason"})`);
        }
        markGood(model);
      } catch (e) {
        if (e instanceof FatalAiError) return fallback(user, question, tools, e.message);
        if (!(e instanceof ModelError)) throw e;
        markBad(e);
        data = null;
        order = order.slice(1);
      }
    }

    const parts = data.candidates![0].content!.parts;
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const text = parts.map((p) => (typeof p.text === "string" && !p.thought ? p.text : "")).join("").trim();
      if (text) return { text, tools: used, model };
      markBad(new ModelError(model, "bad", "no text in reply"));
      order = order.slice(1);
      round--; // same round, next model
      if (tried > 12) break;
      continue;
    }

    contents.push({ role: "model", parts });
    const responses = await Promise.all(
      calls.map(async ({ functionCall }) => {
        const name = functionCall!.name;
        used.push(name);
        const result = await runTool(tools, name, functionCall!.args ?? {}, user);
        // Gemini expects an object; keep the payload bounded.
        const json = JSON.stringify(result ?? null);
        const response = json.length > 60_000 ? { truncated: true, data: json.slice(0, 60_000) } : { result };
        return { functionResponse: { name, response } };
      }),
    );
    contents.push({ role: "user", parts: responses });
  }
  return fallback(user, question, tools, "the question needed too many lookups");
}

// ---------- No-AI answer: live figures picked by keywords ----------

const TOPICS: { re: RegExp; tool: string; title: string }[] = [
  { re: /vehicle|fleet|deploy|idle|fit|unfit|registr|2w|3w|city|cities/i, tool: "fleet_overview", title: "Fleet" },
  { re: /driver/i, tool: "driver_overview", title: "Drivers" },
  { re: /movement|transfer|transit|approv/i, tool: "movement_overview", title: "Movements" },
  { re: /ticket|service|repair|issue/i, tool: "ticket_overview", title: "Service tickets" },
  { re: /expense|spend|spent|cost|₹|rupee|amount|money/i, tool: "expense_overview", title: "Expenses" },
  { re: /target|login|utili[sz]ation|achiev|rental|onboard/i, tool: "daily_targets", title: "Daily targets" },
];

const label = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).replace(/(\d)w\b/i, "$1W");

async function fallback(user: SessionUser, question: string, tools: ReturnType<typeof toolsFor>, why: string): Promise<AiAnswer> {
  const allowed = new Set(tools.map((t) => t.name));
  let picked = TOPICS.filter((t) => allowed.has(t.tool) && t.re.test(question));
  if (!picked.length) picked = TOPICS.filter((t) => allowed.has(t.tool));
  if (!picked.length) {
    return { text: `The AI is unavailable (${why}), and your account has no module access to show figures from.`, tools: [], model: null };
  }
  const sections = await Promise.all(
    picked.map(async (t) => {
      const raw = (await runTool(tools, t.tool, {}, user)) as Record<string, unknown>;
      const data = (raw && typeof raw.totals === "object" ? raw.totals : raw) as Record<string, unknown>;
      const rows = Object.entries(data ?? {})
        .filter(([, v]) => typeof v === "number")
        .map(([k, v]) => `| ${label(k)} | ${/amount|total|month/i.test(k) && t.tool === "expense_overview" ? `₹${Math.round(v as number).toLocaleString("en-IN")}` : (v as number).toLocaleString("en-IN")} |`);
      return `**${t.title}**\n\n| Measure | Now |\n|---|---|\n${rows.join("\n")}`;
    }),
  );
  return {
    text: `The AI couldn't answer just now (${why}), so here are the live figures instead:\n\n${sections.join("\n\n")}\n\n*Ask again in a minute for a full answer.*`,
    tools: picked.map((t) => t.tool),
    model: null,
  };
}
