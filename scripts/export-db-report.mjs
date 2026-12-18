// Prints data counts from a STAGED ArunTech SQLite copy (read-only report).
// Usage: DATABASE_URL=file:<staged custom.db> node scripts/export-db-report.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { PrismaClient } = require("@prisma/client");

const db = new PrismaClient();

const count = async (name, fn) => {
  try {
    console.log(`${name}: ${await fn()}`);
  } catch (e) {
    console.log(`${name}: ERROR ${e.message.slice(0, 80)}`);
  }
};

await count("Users", () => db.user.count());
await count("Clients", () => db.client.count());
await count("Plants", () => db.plant.count());
await count("Employees (User w/ role)", () => db.user.count({ where: { role: { not: "ADMIN" } } }));
await count("PipelineInspections (all report types)", () => db.pipelineInspection.count());
const byType = await db.pipelineInspection.groupBy({ by: ["reportType"], _count: true });
for (const t of byType.sort((a, b) => a.reportType.localeCompare(b.reportType))) {
  console.log(`  reportType ${t.reportType}: ${t._count}`);
}
await count("TankRlaAssessments", () => db.tankRlaAssessment.count());
await count("Equipments", () => (db.equipment ? db.equipment.count() : 0));
await db.$disconnect();
