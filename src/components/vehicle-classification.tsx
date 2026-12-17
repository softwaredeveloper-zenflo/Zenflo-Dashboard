import { sql, type SQL } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { vehicles } from "@/db/schema";
import { CATEGORIES, CATEGORY_LABEL, type Category } from "@/lib/constants";
import { Card, CardHeader, CardTitle, Table, Td, Th } from "./ui/card";

type Counts = { total: number; fit: number; unfit: number };
type VariantRow = Counts & { variant: string | null };
type Group = Counts & { category: Category | null; variants: VariantRow[] };

const zero = (): Counts => ({ total: 0, fit: 0, unfit: 0 });
function add(a: Counts, b: Counts) {
  a.total += b.total;
  a.fit += b.fit;
  a.unfit += b.unfit;
}

// Vehicles classified by type (category) -> variant -> Fit / Unfit, one table
// per type side by side (2-Wheeler left, 3-Wheeler right).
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
      <div className="grid gap-4 p-4 pt-2 lg:grid-cols-2">
        {groups.map((g) => (
          <div key={cat(g.category)} className="overflow-hidden rounded-xl ring-1 ring-slate-200/70">
            <Table>
              <thead>
                <tr>
                  <Th>{g.category ? CATEGORY_LABEL[g.category] : "Type not set"}</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Fit</Th>
                  <Th className="text-right">Unfit</Th>
                </tr>
              </thead>
              <tbody>
                {g.variants.map((v) => (
                  <tr key={v.variant ?? "none"} className="hover:bg-muted/40">
                    <Td className="text-sm">{v.variant ?? <span className="text-muted-foreground">Variant not given</span>}</Td>
                    {cells(v, cat(g.category), v.variant ?? "none")}
                  </tr>
                ))}
                <tr className="border-t-2 border-border bg-slate-50">
                  <Td className="font-semibold">Total</Td>
                  {cells(g, cat(g.category), "", true)}
                </tr>
              </tbody>
            </Table>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function VehicleClassificationSkeleton() {
  return <div className="surface mb-5 h-48 animate-pulse" />;
}
