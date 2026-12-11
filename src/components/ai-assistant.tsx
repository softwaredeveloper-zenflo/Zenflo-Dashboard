"use client";

import { ArrowUp, Bot, CheckCheck, MessageCircle, RotateCcw, Sparkles, X } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "model"; text: string; at: number; tools?: string[]; error?: boolean };

const STORE = "zenflo-ai-chat";
const SUGGESTIONS = [
  "How many vehicles are idle and unfit, by city?",
  "Summarise the open service tickets",
  "Which city spent the most on expenses this month?",
  "Did we hit yesterday's login target?",
  "Tickets raised vs resolved in the last 30 days",
];

const TOOL_LABEL: Record<string, string> = {
  fleet_overview: "fleet",
  vehicles_by_city: "cities",
  search_vehicles: "vehicles",
  driver_overview: "drivers",
  search_drivers: "drivers",
  movement_overview: "movements",
  list_movements: "movements",
  ticket_overview: "tickets",
  list_tickets: "tickets",
  expense_overview: "expenses",
  expenses_breakdown: "expenses",
  daily_trend: "trend",
  daily_report: "daily report",
  daily_targets: "daily targets",
};

const time = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

// Floating chat button (bottom right of every app page). Opens a chat window
// whose answers come from Gemini reading live records through
// permission-checked tools on the server. The chat survives page changes and
// reloads for this browser tab.
export function AiChatWidget({ firstName }: { firstName: string }) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [input, setInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [unread, setUnread] = React.useState(false);
  const listRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const openRef = React.useRef(open);
  openRef.current = open;

  React.useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE) ?? "[]");
      if (Array.isArray(saved)) setMessages(saved);
    } catch {
      // ignore a damaged entry
    }
  }, []);
  React.useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-40)));
    } catch {
      // storage full or blocked
    }
  }, [messages]);

  React.useEffect(() => {
    if (!open) return;
    setUnread(false);
    requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      inputRef.current?.focus();
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  React.useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  // Grow the text box with its content (up to max-h).
  React.useEffect(() => {
    const t = inputRef.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [input]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Msg[] = [...messages, { role: "user", text: q, at: Date.now() }];
    setMessages(next);
    setInput("");
    setBusy(true);
    let reply: Msg;
    try {
      const history = next.filter((m) => !m.error).slice(-12).map(({ role, text }) => ({ role, text }));
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history, page: pathname }),
      });
      const data = await res.json().catch(() => ({ error: "The AI service did not respond." }));
      reply = data.error
        ? { role: "model", text: data.error, at: Date.now(), error: true }
        : { role: "model", text: data.text, at: Date.now(), tools: [...new Set<string>(data.tools ?? [])] };
    } catch {
      reply = { role: "model", text: "Could not reach the server. Check your connection.", at: Date.now(), error: true };
    }
    setMessages((m) => [...m, reply]);
    setBusy(false);
    if (!openRef.current) setUnread(true);
    else inputRef.current?.focus();
  }

  return (
    <>
      {/* ---------- Chat window ---------- */}
      <div
        role="dialog"
        aria-label="Zenflo AI chat"
        aria-hidden={!open}
        data-no-pulse
        className={cn(
          "ai-window fixed z-50 flex flex-col overflow-hidden bg-[#f0f4f8] shadow-[0_30px_80px_-20px_rgb(15_23_42/0.55),0_0_0_1px_rgb(15_23_42/0.06)] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          "inset-0 sm:inset-auto sm:bottom-24 sm:right-6 sm:h-[min(620px,calc(100vh-8rem))] sm:w-[390px] sm:rounded-2xl",
          "origin-bottom-right",
          open ? "visible translate-y-0 scale-100 opacity-100" : "pointer-events-none invisible translate-y-4 scale-95 opacity-0",
        )}
      >
        {/* Header */}
        <header className="relative flex items-center gap-3 bg-[linear-gradient(135deg,rgb(var(--accent-700)),rgb(var(--accent-500))_60%,rgb(var(--accent-partner)))] px-4 py-3 text-white">
          <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40">
            <Bot className="h-5 w-5" aria-hidden />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-white" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight">Zenflo AI</p>
            <p className="text-xs text-white/80">{busy ? "typing…" : "online · reads your live records"}</p>
          </div>
          {messages.length ? (
            <button type="button" onClick={() => setMessages([])} title="New chat" aria-label="New chat" className="rounded-full p-2 transition hover:bg-white/15">
              <RotateCcw className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
          <button type="button" onClick={() => setOpen(false)} title="Close" aria-label="Close chat" className="rounded-full p-2 transition hover:bg-white/15">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>

        {/* Messages */}
        <div ref={listRef} className="ai-chat-bg flex-1 space-y-2 overflow-y-auto px-3 py-4" aria-live="polite">
          <Bubble role="model">
            <p>
              Hi {firstName} 👋 I&apos;m <strong>Zenflo AI</strong>. Ask me anything about your vehicles, drivers, movements, service tickets or expenses.
            </p>
          </Bubble>
          {!messages.length ? (
            <div className="flex flex-col items-end gap-1.5 pt-1">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="rounded-full border border-teal-600/20 bg-white px-3 py-1.5 text-left text-xs text-teal-800 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-500 hover:shadow"
                >
                  <Sparkles className="mr-1 inline h-3 w-3 text-teal-500" aria-hidden />
                  {s}
                </button>
              ))}
            </div>
          ) : null}
          {messages.map((m, i) => (
            <Bubble key={i} role={m.role} error={m.error} at={m.at}>
              {m.role === "model" && !m.error ? <Markdown text={m.text} /> : <p className="whitespace-pre-wrap">{m.text}</p>}
              {m.tools?.length ? (
                <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  Checked
                  {[...new Set(m.tools.map((t) => TOOL_LABEL[t] ?? t))].map((t) => (
                    <span key={t} className="rounded bg-slate-100 px-1.5 text-slate-500">
                      {t}
                    </span>
                  ))}
                </p>
              ) : null}
            </Bubble>
          ))}
          {busy ? (
            <div className="flex">
              <div className="rounded-2xl rounded-tl-sm bg-white px-4 py-3 shadow-sm">
                <span className="ai-typing" aria-label="Zenflo AI is typing">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {/* Composer */}
        <form
          className="ai-composer flex items-end gap-2 border-t border-slate-200/70 bg-[#f0f4f8] p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            maxLength={2000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            placeholder="Type a question"
            aria-label="Message Zenflo AI"
            className="max-h-28 min-h-[42px] flex-1 resize-none rounded-3xl border-0 bg-white px-4 py-2.5 text-sm shadow-sm ring-1 ring-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send"
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-button transition hover:scale-105 disabled:opacity-40 disabled:hover:scale-100"
          >
            <ArrowUp className="h-5 w-5" aria-hidden />
          </button>
        </form>
      </div>

      {/* ---------- Floating button ---------- */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close Zenflo AI" : "Chat with Zenflo AI"}
        aria-expanded={open}
        data-no-pulse
        className={cn(
          "ai-fab group fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full text-white sm:bottom-6 sm:right-6",
          open && "max-sm:hidden",
        )}
      >
        {!open ? <span aria-hidden className="ai-fab-ring" /> : null}
        <span className={cn("absolute transition-all duration-300", open ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100")}>
          <MessageCircle className="h-7 w-7" aria-hidden />
          <Sparkles className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2" aria-hidden />
        </span>
        <span className={cn("absolute transition-all duration-300", open ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0")}>
          <X className="h-6 w-6" aria-hidden />
        </span>
        {unread ? <span className="absolute right-0 top-0 h-3.5 w-3.5 rounded-full bg-red-500 ring-2 ring-white" /> : null}
        {!open ? (
          <span className="pointer-events-none absolute right-[calc(100%+0.75rem)] whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition group-hover:opacity-100">
            Ask Zenflo AI
          </span>
        ) : null}
      </button>
    </>
  );
}

function Bubble({ role, error, at, children }: { role: "user" | "model"; error?: boolean; at?: number; children: React.ReactNode }) {
  const mine = role === "user";
  return (
    <div className={cn("flex animate-rise", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "relative max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-relaxed text-slate-800 shadow-sm",
          mine ? "rounded-tr-sm bg-teal-100" : "rounded-tl-sm bg-white",
          error && "bg-red-50 text-red-700 ring-1 ring-red-200",
        )}
      >
        {children}
        {at ? (
          <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-slate-400">
            {time(at)}
            {mine ? <CheckCheck className="h-3 w-3 text-sky-500" aria-hidden /> : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}

// ---------- Minimal Markdown (no HTML injection: everything is React text) ----------

function inline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={m.index} className="font-semibold text-slate-900">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={m.index} className="rounded bg-slate-100 px-1 text-[0.85em]">{t.slice(1, -1)}</code>);
    else out.push(<em key={m.index}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: React.ReactNode[] = [];
  const bullet = /^\s*([-*•]|\d+[.)])\s+/;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      blocks.push(
        <div key={i} className="my-1.5 overflow-x-auto rounded-lg ring-1 ring-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>{head.map((h, k) => <th key={k} className="px-2 py-1.5 font-medium">{inline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, k) => (
                <tr key={k} className="border-t border-slate-100">
                  {r.map((c, j) => <td key={j} className="px-2 py-1.5 tabular-nums">{inline(c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && bullet.test(lines[i])) items.push(lines[i++].replace(bullet, ""));
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={i} className={cn("my-1 space-y-0.5 pl-5", ordered ? "list-decimal" : "list-disc marker:text-teal-500")}>
          {items.map((it, k) => <li key={k}>{inline(it)}</li>)}
        </List>,
      );
      continue;
    }
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(<p key={i} className="mb-0.5 mt-1.5 font-semibold text-slate-900">{inline(h[1])}</p>);
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !bullet.test(lines[i]) && !lines[i].trim().startsWith("|") && !/^#{1,4}\s/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={i} className="my-0.5">{inline(para.join(" "))}</p>);
  }
  return <div>{blocks}</div>;
}
