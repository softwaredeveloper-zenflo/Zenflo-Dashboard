import Link from "next/link";
import { CATEGORY_LABEL, MOVEMENT_STATUS_LABEL, MOVEMENT_TYPE_LABEL } from "@/lib/constants";
import { place, type MovementRow } from "@/lib/movement-queries";
import { batchNo, formatDate, formatInr, movementNo } from "@/lib/utils";
import { StatusBadge, Table, Td, Th } from "./ui/card";

export function MovementTable({ rows }: { rows: MovementRow[] }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Request</Th>
          <Th>Vehicle</Th>
          <Th>Type</Th>
          <Th>From</Th>
          <Th>To</Th>
          <Th>Proposed date</Th>
          <Th>Cost</Th>
          <Th>Requested by</Th>
          <Th>Status</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.m.id} className="hover:bg-muted/40">
            <Td className="whitespace-nowrap">
              <Link href={`/movements/${r.m.id}`} className="font-medium text-primary hover:underline">
                {movementNo(r.m.seq)}
              </Link>
              {r.m.batchId && r.batchSeq ? (
                <Link href={`/movements/batch/${r.m.batchId}`} className="mt-0.5 block w-fit rounded bg-indigo-50 px-1.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100">
                  {batchNo(r.batchSeq)}
                </Link>
              ) : null}
            </Td>
            <Td>
              <span className="font-mono text-xs">{r.chassisNo}</span>
              <span className="block text-xs text-muted-foreground">
                {r.registrationNo ?? "Not registered"}
                {r.category ? ` - ${CATEGORY_LABEL[r.category]}` : ""}
              </span>
            </Td>
            <Td className="whitespace-nowrap">{MOVEMENT_TYPE_LABEL[r.m.movementType]}</Td>
            <Td>{place(r.fromCity, r.fromHub)}</Td>
            <Td>{place(r.toCity, r.toHub)}</Td>
            <Td className="whitespace-nowrap">{formatDate(r.m.proposedDate)}</Td>
            <Td className="whitespace-nowrap">{formatInr(r.m.estimatedCost)}</Td>
            <Td>{r.requesterName ?? "-"}</Td>
            <Td>
              <StatusBadge value={r.m.status} label={MOVEMENT_STATUS_LABEL[r.m.status]} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
