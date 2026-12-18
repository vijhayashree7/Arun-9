// One-off seed: insert the ASME B36.19M stainless-steel pipe rows (the
// client-verified stainless chart from src/lib/domain/pipe-standards.ts)
// into the PipeStandard table so the RLA nozzle editor can offer real
// stainless schedules/thicknesses. Existing rows are never overwritten —
// only missing standard/edition/size/schedule combinations are inserted.
import { db } from "@/lib/db";
import { ASME_B36_19M_SEED } from "../src/lib/domain/pipe-standards";

async function main() {
  let inserted = 0;
  let existing = 0;
  for (const s of ASME_B36_19M_SEED) {
    const key = {
      standard: s.standard,
      edition: s.edition,
      nominalSizeInch: s.nominalSizeInch,
      schedule: s.schedule,
    };
    const found = await db.pipeStandard.findUnique({ where: { standard_edition_nominalSizeInch_schedule: key } });
    if (found) { existing += 1; continue; }
    await db.pipeStandard.create({
      data: {
        standard: s.standard,
        edition: s.edition,
        nominalSizeInch: s.nominalSizeInch,
        nominalSizeMm: s.nominalSizeMm,
        dn: s.dn,
        schedule: s.schedule,
        wallThicknessMm: s.wallThicknessMm,
        oD_mm: s.oD_mm ?? null,
        isVerified: true, // seeded from the client's verified chart
        notes: "Seeded from the client-verified ASME B36.19M stainless chart (RLA nozzle dataset)",
      },
    });
    inserted += 1;
  }
  console.log(`B36.19M seed complete: inserted=${inserted} existing=${existing} total=${ASME_B36_19M_SEED.length}`);
  const counts = await prisma.pipeStandard.groupBy({ by: ["standard"], _count: true });
  console.log(counts);
}

main().finally(() => db.$disconnect());
