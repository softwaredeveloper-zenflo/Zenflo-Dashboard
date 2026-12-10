// Picks a working Gemini model for every request.
//
// - Candidates: GEMINI_MODEL (comma-separated, tried first), then built-in
//   defaults, then whatever else the key can use (from the ListModels API,
//   refreshed every 6 h). Retired names are dropped automatically.
// - The last model that worked is tried first.
// - A failing model is benched for a while and the next one is tried:
//   not found / retired 6 h, quota (429) as long as Google asks (free-tier
//   quotas are per model, so another model usually still works),
//   overloaded / timeout 30 s.
// - Only an invalid API key stops the chain: no model can work then.

const API = "https://generativelanguage.googleapis.com/v1beta";

// Newest-first, all with function calling and a free tier.
const DEFAULTS = [
  "gemini-flash-latest",
  "gemini-flash-lite-latest",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
];

// Model families that cannot do chat + function calling.
const NOT_CHAT = /(embed|aqa|imagen|veo|image|tts|audio|live|native|robotics|computer-use|gemma|learnlm|thinking-exp|vision)/i;

type Health = { until: number; reason: string };
const bench = new Map<string, Health>();
let lastGood: string | null = null;
let catalog: { at: number; names: string[] } | null = null;

export class FatalAiError extends Error {}
export class ModelError extends Error {
  constructor(
    public model: string,
    public kind: "gone" | "quota" | "busy" | "bad",
    message: string,
    public retryMs = 0,
  ) {
    super(message);
  }
}

function rank(name: string) {
  const v = Number(/gemini-(\d+(?:\.\d+)?)/.exec(name)?.[1] ?? 0);
  const tier = /latest/.test(name) ? 3 : /flash-lite/.test(name) ? 1 : /flash/.test(name) ? 2 : /pro/.test(name) ? 0.5 : 0;
  return (/preview|exp/.test(name) ? -0.5 : 0) + tier + v * 10;
}

async function listModels(key: string): Promise<string[] | null> {
  if (catalog && Date.now() - catalog.at < 6 * 3600_000) return catalog.names;
  try {
    const res = await fetch(`${API}/models?pageSize=1000`, { headers: { "x-goog-api-key": key }, cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) return catalog?.names ?? null;
    const data = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const names = (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => n.startsWith("gemini") && !NOT_CHAT.test(n));
    if (names.length) catalog = { at: Date.now(), names };
    return names.length ? names : (catalog?.names ?? null);
  } catch {
    return catalog?.names ?? null; // discovery is best-effort
  }
}

export async function modelOrder(key: string): Promise<string[]> {
  const pinned = (process.env.GEMINI_MODEL ?? "")
    .split(",")
    .map((s) => s.trim().replace(/^models\//, ""))
    .filter(Boolean);
  const available = await listModels(key);
  // Aliases (-latest) may not appear in ListModels, so keep them regardless.
  const defaults = available ? DEFAULTS.filter((m) => m.endsWith("-latest") || available.includes(m)) : DEFAULTS;
  const discovered = (available ?? []).filter((m) => /flash|pro/.test(m)).sort((a, b) => rank(b) - rank(a));
  // Order: last success, pinned, -latest aliases, newest discovered, old defaults.
  const aliases = defaults.filter((m) => m.endsWith("-latest"));
  const all = [...new Set([...(lastGood ? [lastGood] : []), ...pinned, ...aliases, ...discovered, ...defaults])];

  const now = Date.now();
  const healthy = all.filter((m) => (bench.get(m)?.until ?? 0) <= now);
  // If everything is benched, still try the ones that come back soonest
  // (except retired models): better a try than a refusal.
  const benched = all
    .filter((m) => !healthy.includes(m) && bench.get(m)!.reason !== "gone")
    .sort((a, b) => bench.get(a)!.until - bench.get(b)!.until);
  return [...healthy, ...benched];
}

export function markGood(model: string) {
  lastGood = model;
  bench.delete(model);
}

export function markBad(e: ModelError) {
  const ms = { gone: 6 * 3600_000, quota: Math.max(e.retryMs, 60_000), busy: 30_000, bad: 10 * 60_000 }[e.kind];
  bench.set(e.model, { until: Date.now() + ms, reason: e.kind });
  if (lastGood === e.model) lastGood = null;
  console.warn(`[ai] ${e.model} benched ${Math.round(ms / 1000)}s (${e.kind}): ${e.message.slice(0, 200)}`);
}

// Turns an HTTP failure into "skip this model" or "stop everything".
export function classify(model: string, status: number, detail: string): Error {
  if (status === 401 || /API_KEY_INVALID|API key not valid|API key expired/i.test(detail)) {
    return new FatalAiError("The Gemini API key is not valid. Check GEMINI_API_KEY.");
  }
  if (status === 403 && /SERVICE_DISABLED|has not been used|unregistered callers|API_KEY_SERVICE_BLOCKED/i.test(detail)) {
    return new FatalAiError("The Gemini API is not enabled for this key's Google project. Create the key in aistudio.google.com.");
  }
  if (status === 404 || /not found|is not supported|no longer available|deprecated|unsupported/i.test(detail)) {
    return new ModelError(model, "gone", detail);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(detail)) {
    const s = Number(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(detail)?.[1] ?? 0);
    const daily = /PerDay/i.test(detail);
    return new ModelError(model, "quota", detail, daily ? 3600_000 : s * 1000);
  }
  if (status === 403) return new ModelError(model, "gone", detail); // key has no access to this model
  if (status >= 500) return new ModelError(model, "busy", detail);
  return new ModelError(model, "bad", detail);
}
