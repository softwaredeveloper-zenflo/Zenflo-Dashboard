import { Body, Button, Container, Head, Heading, Hr, Html, Img, Preview, Section, Text } from "@react-email/components";
import * as React from "react";
import { LOGO_CID } from "./logo";

// One layout for every notification; the outbox row stores this payload.
// Written with createElement (no JSX) so the seed scripts can load it too.
export type EmailKpi = {
  label: string;
  value: string;
  note?: string;
  tone?: "teal" | "red" | "amber" | "green" | "slate";
  // A second figure shown on the right of the box (e.g. utilization).
  aside?: { label: string; value: string };
};
export type EmailSection = {
  title: string;
  rows?: [label: string, value: string][];
  table?: { head: string[]; rows: string[][] };
  note?: string;
  // Shown as one long card: true = Zenflo logo green, "red" = dark red.
  highlight?: true | "red";
  // Long cards only: a small line under each figure (same order as rows).
  subs?: (string | null)[];
};
export type EmailPayload = {
  title: string;
  intro: string;
  rows: [label: string, value: string][];
  linkUrl: string;
  linkLabel: string;
  // Optional, for reports: headline figures and titled sections with tables.
  kpis?: EmailKpi[];
  sections?: EmailSection[];
  footer?: string;
  wide?: boolean;
  // Headline boxes per row (default 3).
  kpiColumns?: number;
  // Sender name shown in the inbox (default "Zenflo Platform").
  fromName?: string;
};

// Box notes are "A · B · C"; the Leasing part is shown in green, Rental in red.
export const NOTE_COLOR = { leasing: "#15803d", rental: "#b91c1c" } as const;
export function noteParts(note: string): { text: string; color?: string }[] {
  return note.split(" · ").map((text) => ({
    text,
    color: /^leasing\b/i.test(text) ? NOTE_COLOR.leasing : /^rental\b/i.test(text) ? NOTE_COLOR.rental : undefined,
  }));
}

const TONE: Record<NonNullable<EmailKpi["tone"]>, string> = { teal: "#0f766e", red: "#b91c1c", amber: "#b45309", green: "#15803d", slate: "#334155" };
const cell = { fontSize: 13, padding: "6px 8px", borderBottom: "1px solid #e2e8f0", color: "#0f172a" } as const;

function Kpis({ kpis, perRow = 3 }: { kpis: EmailKpi[]; perRow?: number }) {
  const lines: EmailKpi[][] = [];
  for (let i = 0; i < kpis.length; i += perRow) lines.push(kpis.slice(i, i + perRow));
  return h(
    "table",
    { width: "100%", cellPadding: 0, cellSpacing: 0, role: "presentation", style: { borderCollapse: "separate", borderSpacing: "6px", margin: "8px -6px" } },
    h(
      "tbody",
      null,
      ...lines.map((line, i) =>
        h(
          "tr",
          { key: i },
          ...line.map((k) =>
            h(
              "td",
              {
                key: k.label,
                width: `${Math.floor(100 / perRow)}%`,
                style: { backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", borderTop: `3px solid ${TONE[k.tone ?? "teal"]}`, borderRadius: 6, padding: "10px 12px", verticalAlign: "top" },
              },
              h("div", { style: { fontSize: 11, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4 } }, k.label),
              k.aside
                ? h(
                    "table",
                    { width: "100%", cellPadding: 0, cellSpacing: 0, role: "presentation", style: { borderCollapse: "collapse" } },
                    h(
                      "tbody",
                      null,
                      h(
                        "tr",
                        null,
                        h("td", { style: { fontSize: 22, fontWeight: 700, color: TONE[k.tone ?? "teal"], padding: "2px 0" } }, k.value),
                        h(
                          "td",
                          { align: "right", style: { verticalAlign: "bottom" } },
                          h("div", { style: { fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4 } }, k.aside.label),
                          h("div", { style: { fontSize: 18, fontWeight: 700, color: TONE[k.tone ?? "teal"] } }, k.aside.value),
                        ),
                      ),
                    ),
                  )
                : h("div", { style: { fontSize: 22, fontWeight: 700, color: TONE[k.tone ?? "teal"], margin: "2px 0" } }, k.value),
              k.note
                ? h(
                    "div",
                    { style: { fontSize: 12, color: "#475569" } },
                    ...noteParts(k.note).flatMap((p, i) => [
                      i ? " · " : "",
                      h("span", { key: i, style: p.color ? { color: p.color, fontWeight: 600, whiteSpace: "nowrap" } : { whiteSpace: "nowrap" } }, p.text),
                    ]),
                  )
                : null,
            ),
          ),
        ),
      ),
    ),
  );
}

// Colours of the long cards: background, left border, dividers, small text, accent.
export const HIGHLIGHT = {
  green: { bg: "#0d3320", edge: "#3bc15d", line: "#1f5a37", soft: "#a7e8b8", accent: "#5fd67f" },
  red: { bg: "#450a0a", edge: "#ef4444", line: "#7f1d1d", soft: "#fecaca", accent: "#fca5a5" },
} as const;

// One long card (Zenflo logo green, or red): title on the left, figures side by side.
function HighlightBlock({ section }: { section: EmailSection }) {
  const [name, month] = section.title.split(" · ");
  const figs = section.rows ?? [];
  const c = HIGHLIGHT[section.highlight === "red" ? "red" : "green"];
  const small = { fontSize: 11, color: c.soft, textTransform: "uppercase", letterSpacing: 0.4, whiteSpace: "nowrap" } as const;
  return h(
    "table",
    { width: "100%", cellPadding: 0, cellSpacing: 0, role: "presentation", style: { borderCollapse: "collapse", margin: "18px 0 0", backgroundColor: c.bg, borderRadius: 8, borderLeft: `5px solid ${c.edge}` } },
    h(
      "tbody",
      null,
      h(
        "tr",
        null,
        h(
          "td",
          { style: { padding: "14px 16px" } },
          h(
            "table",
            { width: "100%", cellPadding: 0, cellSpacing: 0, role: "presentation", style: { borderCollapse: "collapse" } },
            h(
              "tbody",
              null,
              h(
                "tr",
                null,
                h(
                  "td",
                  { width: "28%", style: { verticalAlign: "middle", paddingRight: 8 } },
                  h("div", { style: small }, name),
                  month ? h("div", { style: { fontSize: section.highlight === "red" ? 22 : 16, fontWeight: 700, color: c.accent, whiteSpace: "nowrap" } }, month) : null,
                ),
                ...figs.map(([label, value], i) =>
                  h(
                    "td",
                    { key: label, align: "center", width: `${Math.floor(72 / figs.length)}%`, style: { verticalAlign: "middle", padding: "0 6px", borderLeft: `1px solid ${c.line}` } },
                    h("div", { style: small }, label),
                    h("div", { style: { fontSize: 22, fontWeight: 700, color: i === figs.length - 1 ? c.accent : "#ffffff", margin: "2px 0 0" } }, value),
                    section.subs?.[i] ? h("div", { style: { fontSize: 11, color: c.soft, whiteSpace: "nowrap" } }, section.subs[i]) : null,
                  ),
                ),
              ),
            ),
          ),
          section.note ? h("div", { style: { fontSize: 12, color: c.soft, margin: "8px 0 0" } }, section.note) : null,
        ),
      ),
    ),
  );
}

function SectionBlock({ section }: { section: EmailSection }) {
  if (section.highlight) return h(HighlightBlock, { section });
  return h(
    Section,
    { style: { margin: "18px 0 0" } },
    h(Text, { style: { fontSize: 15, fontWeight: 700, color: "#0f172a", margin: "0 0 6px", borderLeft: "3px solid #0f766e", paddingLeft: 8 } }, section.title),
    ...(section.rows ?? []).map(([label, value]) =>
      h(Text, { key: label, style: { fontSize: 14, margin: "3px 0", color: "#0f172a" } }, h("span", { style: { color: "#64748b" } }, `${label}: `), value),
    ),
    section.table && section.table.rows.length
      ? h(
          "table",
          { width: "100%", cellPadding: 0, cellSpacing: 0, role: "presentation", style: { borderCollapse: "collapse", marginTop: 6 } },
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              ...section.table.head.map((t, i) =>
                h("th", { key: t, align: i === 0 ? "left" : "right", style: { ...cell, color: "#64748b", fontSize: 11, textTransform: "uppercase", backgroundColor: "#f1f5f9" } }, t),
              ),
            ),
          ),
          h(
            "tbody",
            null,
            ...section.table.rows.map((r, ri) =>
              h("tr", { key: ri }, ...r.map((v, i) => h("td", { key: i, align: i === 0 ? "left" : "right", style: cell }, v))),
            ),
          ),
        )
      : null,
    section.note ? h(Text, { style: { fontSize: 12, color: "#64748b", margin: "6px 0 0" } }, section.note) : null,
  );
}

const h = React.createElement;

export function NotificationEmail({ title, intro, rows, linkUrl, linkLabel, kpis, sections, footer, wide, kpiColumns }: EmailPayload) {
  return h(
    Html,
    null,
    h(Head, null),
    h(Preview, null, title),
    h(
      Body,
      { style: { backgroundColor: "#f4f5f7", fontFamily: "Arial, Helvetica, sans-serif", margin: 0, padding: "24px 0" } },
      h(
        Container,
        { style: { backgroundColor: "#ffffff", borderRadius: 8, padding: 24, maxWidth: wide ? 680 : 560 } },
        // Logo travels as an inline attachment (cid), see outbox.ts.
        h(Img, { src: `cid:${LOGO_CID}`, alt: "Zenflo", width: 56, height: 60, style: { display: "block", margin: "0 0 4px" } }),
        h(Heading, { as: "h2", style: { fontSize: 20, margin: "8px 0 12px" } }, title),
        h(Text, { style: { fontSize: 14, color: "#334155" } }, intro),
        h(
          Section,
          null,
          ...rows.map(([label, value]) =>
            h(
              Text,
              { key: label, style: { fontSize: 14, margin: "4px 0", color: "#0f172a" } },
              h("span", { style: { color: "#64748b" } }, `${label}: `),
              value,
            ),
          ),
        ),
        kpis?.length ? h(Kpis, { kpis, perRow: kpiColumns }) : null,
        ...(sections ?? []).map((section) => h(SectionBlock, { key: section.title, section })),
        h(
          Section,
          { style: { margin: "20px 0 8px" } },
          h(
            Button,
            {
              href: linkUrl,
              style: { backgroundColor: "#0f766e", color: "#ffffff", padding: "10px 18px", borderRadius: 6, fontSize: 14, textDecoration: "none" },
            },
            linkLabel,
          ),
        ),
        h(Hr, null),
        h(
          Text,
          { style: { fontSize: 12, color: "#64748b" } },
          footer ?? "You will be asked to sign in. Requests cannot be approved or rejected from this email.",
        ),
      ),
    ),
  );
}
