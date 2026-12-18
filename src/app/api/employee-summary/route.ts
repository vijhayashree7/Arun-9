// GET /api/employee-summary - dashboard summary cards for employees
//
// Returns counts for the CURRENT user's reports:
//   myTotalReports
//   myDrafts         (status = "Draft")
//   mySubmitted      (status = "Submitted for Review")
//   myReturned       (status = "Returned for Revision")  ← needs attention
//   myApproved       (status = "Approved")
//   myChangesPending (status = "Changes Pending Review")
//
// Plus lists of:
//   - draft reports (so the employee can pick up where they left off)
//   - returned reports (so the employee knows what needs fixing)
//   - approved reports (so the employee can view/download them)

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const where = { inspectorId: session.id };

  const [
    myTotalReports,
    myDrafts,
    mySubmitted,
    myReturned,
    myApproved,
    myChangesPending,
  ] = await Promise.all([
    db.pipelineInspection.count({ where }),
    db.pipelineInspection.count({ where: { ...where, status: "Draft" } }),
    db.pipelineInspection.count({ where: { ...where, status: "Submitted for Review" } }),
    db.pipelineInspection.count({ where: { ...where, status: "Returned for Revision" } }),
    db.pipelineInspection.count({ where: { ...where, status: "Approved" } }),
    db.pipelineInspection.count({ where: { ...where, status: "Changes Pending Review" } }),
  ]);

  // Draft reports — employee can pick up editing. Include reportType so
  // the dashboard can show which kind of report it is.
  const draftList = await db.pipelineInspection.findMany({
    where: { ...where, status: "Draft" },
    orderBy: { updatedAt: "desc" },
    take: 10,
    include: {
      client: { select: { id: true, name: true } },
      plant: { select: { id: true, name: true, location: true } },
      _count: { select: { measurements: true, visualObservations: true } },
    },
  });

  // Returned reports — employee needs to address admin's comments
  const returnedList = await db.pipelineInspection.findMany({
    where: { ...where, status: "Returned for Revision" },
    orderBy: { updatedAt: "desc" },
    take: 10,
    include: {
      client: { select: { id: true, name: true } },
      plant: { select: { id: true, name: true, location: true } },
      returnedBy: { select: { id: true, name: true } },
      _count: { select: { measurements: true, visualObservations: true } },
    },
  });

  // Approved reports — employee can view/download
  const approvedList = await db.pipelineInspection.findMany({
    where: { ...where, status: "Approved" },
    orderBy: { updatedAt: "desc" },
    take: 10,
    include: {
      client: { select: { id: true, name: true } },
      plant: { select: { id: true, name: true, location: true } },
      approver: { select: { id: true, name: true } },
      _count: { select: { measurements: true, revisions: true, visualObservations: true } },
    },
  });

  // Recent reports — EVERY report of the employee across all statuses AND
  // ALL report modules, newest first: the dashboard's "My Recent Reports"
  // card mirrors Report History from the same source. GLOBAL CORRECTION:
  // reports actually saved/created in ANY module (Metro, VBT, ECT, RFET,
  // Hardness, UT (GOV), Borescope, Hose Scope, Vessel RLA, Tank RLA legacy)
  // appear here too — one entry per saved report row (never per edit),
  // each stamped with its `module` so the dashboard opens the right editor.
  const MODULE_TABLES = [
    { module: "PIPELINE", delegate: "pipelineInspection" },
    { module: "METRO", delegate: "metroInspection" },
    { module: "VBT", delegate: "vbtInspection" },
    { module: "ECT", delegate: "ectInspection" },
    { module: "RFET", delegate: "rfetInspection" },
    { module: "HARDNESS", delegate: "hardnessInspection" },
    { module: "UTGOV", delegate: "utGovReport" },
    { module: "BORES", delegate: "borescopeInspection" },
    { module: "HOSE", delegate: "hoseScopeInspection" },
    { module: "RLA", delegate: "rlaAssessment" },
    { module: "TANKRLA", delegate: "tankRlaAssessment" },
  ] as const;

  type ModuleRow = {
    id: string; reportNumber: string; reportType: string; status: string;
    revisionNumber: number; inspectionDate: Date; submittedAt: Date | null;
    updatedAt: Date; createdAt: Date; location: string | null;
    client: { id: string; name: string } | null;
    plant: { id: string; name: string; location: string | null } | null;
    inspector?: { id: string; name: string } | null;
  };

  const recentLists = await Promise.all(
    MODULE_TABLES.map(async ({ module, delegate }) => {
      const model = (db as unknown as Record<string, {
        findMany: (args: {
          where: Record<string, unknown>;
          orderBy: Record<string, string>;
          take: number;
          include: Record<string, unknown>;
        }) => Promise<ModuleRow[]>;
      }>)[delegate];
      if (!model) return [] as Array<ModuleRow & { module: string }>;
      try {
        const rows = await model.findMany({
          where: { inspectorId: session.id },
          orderBy: { updatedAt: "desc" },
          take: 30,
          include: {
            client: { select: { id: true, name: true } },
            plant: { select: { id: true, name: true, location: true } },
          },
        });
        return rows.map((r) => ({ ...r, module }));
      } catch {
        return [] as Array<ModuleRow & { module: string }>;
      }
    }),
  );
  const recentList = recentLists
    .flat()
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 30);

  // Stamp the module discriminator on the pipeline-only workflow lists too,
  // so the dashboard's openByModule switch works for every row it renders.
  const draftListWithModule = draftList.map((r) => ({ ...r, module: "PIPELINE" as const }));
  const returnedListWithModule = returnedList.map((r) => ({ ...r, module: "PIPELINE" as const }));
  const approvedListWithModule = approvedList.map((r) => ({ ...r, module: "PIPELINE" as const }));

  return NextResponse.json({
    counts: {
      myTotalReports,
      myDrafts,
      mySubmitted,
      myReturned,
      myApproved,
      myChangesPending,
    },
    draftList: draftListWithModule,
    returnedList: returnedListWithModule,
    approvedList: approvedListWithModule,
    recentList,
  });
}
