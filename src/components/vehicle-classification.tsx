import { sql, type SQL } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { vehicles } from "@/db/schema";
import { CATEGORIES, CATEGORY_LABEL, type Category } from "@/lib/constants";
import { Card, CardHeader, CardTitle, Table, Td, Th } from "./ui/card";

type Counts = { total: number; fit: number; unfit: number; readyFit: number; idleUnfit: number };
type VariantRow = Counts & { variant: string | null };
type Group = Counts & { category: Category | null; variants: VariantRow[] };

const zero = (): Counts => ({ total: 0, fit: 0, unfit: 0, readyFit: 0, idleUnfit: 0 });
function add(a: Counts, b: Counts) {
  a.total += b.total;
  a.fit += b.fit;
  a.unfit += b.unfit;
  a.readyFit += b.readyFit;
  a.idleUnfit += b.idleUnfit;
}

// Vehicles classified by type (category) -> variant -> Fit / Unfit, with the
// idle split (idle + fit = ready to deploy; idle + unfit = needs repair).
// Follows the page's other filters (city, hub, business model, ...), but not
// category / variant / condition, so the whole matrix stays visible. Every
// number links to the matching vehicle list.
export async function VehicleClassification({ where, link }: { where?: SQL; link: (p: { category: string; variant: string; condition?: string; deployment?: string }) => string }) {
  const rows = await db
    .select({
      category: vehicles.category,
      variant: sql<string | null>`nullif(trim(${vehicles.variant}), '')`,
      total: sql<number>`count(*)`.mapWith(Number),
      fit: sql<number>`count(*) filter (where ${vehicles.condition} = 'fit')`.mapWith(Number),
      unfit: sql<number>`count(*) filter (where ${vehicles.condition} = 'unfit')`.mapWith(Number),
      readyFit: sql<number>`count(*) filter (where ${vehicles.condition} = 'fit' and ${vehicles.deploymentStatus} = 'idle')`.mapWith(Number),
      idleUnfit: sql<number>`count(*) filter (where ${vehicles.condition} = 'unfit' and ${vehicles.deploymentStatus} = 'idle')`.mapWith(Number),
    })
    .from(vehicles)
    .where(where)
    .groupBy(vehicles.category, sql`2`);

  if (!rows.length) return null;

  const order: (Category | null)[] = [...CATEGORIES, null];
  const all = zero();
  const groups: Group[] = order
    .map((category) => {
      const g: Group = { category, ...zero(), variants: [] };
      for (const r of rows.filter((x) => x.category === category)) {
        g.variants.push(r);
        add(g, r);
      }
      g.variants.sort((a, b) => (a.variant === null ? 1 : b.variant === null ? -1 : b.total - a.total));
      add(all, g);
      return g;
    })
    .filter((g) => g.total > 0);

  const cat = (c: Category | null) => c ?? "none";
  const num = (n: number, href: string, tone = "") =>
    n ? (
      <Link href={href} className={`font-medium tabular-nums hover:underline ${tone}`}>
        {n.toLocaleString("en-IN")}
      </Link>
    ) : (
      <span className="tabular-nums text-muted-foreground">0</span>
    );

  const cells = (c: Counts, category: string, variant: string, strong = false) => (
    <>
      <Td className={`text-right ${strong ? "font-semibold" : ""}`}>{num(c.total, link({ category, variant }), "text-slate-900")}</Td>
      <Td className="text-right">{num(c.fit, link({ category, variant, condition: "fit" }), "text-emerald-700")}</Td>
      <Td className="text-right">{num(c.unfit, link({ category, variant, condition: "unfit" }), "text-red-700")}</Td>
      <Td className="w-40">
        <FitBar fit={c.fit} total={c.total} />
      </Td>
      <Td className="text-right">{num(c.readyFit, link({ category, variant, condition: "fit", deployment: "idle" }), "text-emerald-700")}</Td>
      <Td className="text-right">{num(c.idleUnfit, link({ category, variant, condition: "unfit", deployment: "idle" }), "text-red-700")}</Td>
    </>
  );

  return (
    <Card className="mb-5">
      <CardHeader className="pb-2">
        <CardTitle>Type and variant: Fit / Unfit</CardTitle>
        <p className="text-sm text-muted-foreground">
          {all.total.toLocaleString("en-IN")} vehicle(s): {all.fit.toLocaleString("en-IN")} fit, {all.unfit.toLocaleString("en-IN")} unfit. Follows the city, hub, business model and other list filters. Click any number to open those vehicles.
        </p>
      </CardHeader>
      <Table>
        <thead>
          <tr>
            <Th>Type / variant</Th>
            <Th className="text-right">Total</Th>
            <Th className="text-right">Fit</Th>
            <Th className="text-right">Unfit</Th>
            <Th>Fit share</Th>
            <Th className="text-right">Idle and fit (ready)</Th>
            <Th className="text-right">Idle and unfit (repair)</Th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={cat(g.category)} className="border-t-2 border-border">
            <tr className="bg-slate-50">
              <Td className="font-semibold">{g.category ? CATEGORY_LABEL[g.category] : "Type not set"}</Td>
              {cells(g, cat(g.category), "", true)}
            </tr>
            {g.variants.map((v) => (
              <tr key={v.variant ?? "none"} className="hover:bg-muted/40">
                <Td className="pl-8 text-sm">{v.variant ?? <span className="text-muted-foreground">Variant not given</span>}</Td>
                {cells(v, cat(g.category), v.variant ?? "none")}
              </tr>
            ))}
          </tbody>
        ))}
        {groups.length > 1 ? (
          <tbody className="border-t-2 border-border">
            <tr className="bg-slate-100">
              <Td className="font-semibold">All types</Td>
              {cells(all, "", "", true)}
            </tr>
          </tbody>
        ) : null}
      </Table>
    </Card>
  );
}

function FitBar({ fit, total }: { fit: number; total: number }) {
  const pct = total ? Math.round((fit / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2" title={`${pct}% fit, ${100 - pct}% unfit`}>
      <div className="flex h-2 flex-1 gap-0.5 overflow-hidden rounded-full">
        {fit ? <div className="h-2 rounded-l-full bg-emerald-500" style={{ width: `${pct}%` }} /> : null}
        {total - fit ? <div className="h-2 flex-1 rounded-r-full bg-red-400" /> : null}
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{pct}%</span>
    </div>
  );
}

export function VehicleClassificationSkeleton() {
  return <div className="surface mb-5 h-48 animate-pulse" />;
}
