// GET  /api/pipeline-inspections/[id]/certificates - list certificates
// POST /api/pipeline-inspections/[id]/certificates - upload a certificate (multipart)

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { writeFileSync, mkdirSync, unlinkSync } from "fs";
import { join } from "path";

const CERT_STORAGE_DIR = join(process.cwd(), "storage", "certificates");
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx < 0) return "";
  return filename.slice(idx).toLowerCase();
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const report = await db.pipelineInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const items = await db.inspectionCertificate.findMany({
    where: { pipelineInspectionId: id },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
  });
  return NextResponse.json({ items });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const report = await db.pipelineInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const editableStatuses = ["Draft", "Returned for Revision", "Changes Pending Review"];
  if (!isAdmin && !editableStatuses.includes(report.status)) {
    return NextResponse.json({ error: `Cannot add certificates to a report in "${report.status}" state.` }, { status: 403 });
  }

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const category = (formData.get("category") as string) || "EQUIPMENT";
  const title = (formData.get("title") as string) || "";
  // Manual caption only — the filename is never used as a caption fallback.
  const caption = ((formData.get("caption") as string) || "").trim() || null;

  if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });
  if (!["EQUIPMENT", "PERSONNEL"].includes(category)) {
    return NextResponse.json({ error: "Category must be EQUIPMENT or PERSONNEL" }, { status: 400 });
  }
  const ext = getFileExtension(file.name);
  if (!ALLOWED_EXTENSIONS[ext]) {
    return NextResponse.json({ error: `Unsupported format: ${ext}. Allowed: PDF, PNG, JPG, JPEG.` }, { status: 400 });
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: `File too large. Maximum: 50 MB.` }, { status: 400 });
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  mkdirSync(CERT_STORAGE_DIR, { recursive: true });

  const certTitle = title.trim() || file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  // Report numbers routinely contain "/" (e.g. "ATL/UTG/IAL/2026/063" — the
  // standard Tank UT Thickness numbering). Unsanitised, those slashes became
  // sub-directory separators inside the storage path and writeFileSync
  // failed with ENOENT → every certificate upload 500'd. Flatten everything
  // outside [A-Za-z0-9._-] to "_" — the SAME convention the photos route
  // already uses for its filenames.
  const safeReportNumber =
    report.reportNumber.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "report";
  const safeFileName = `${safeReportNumber}-${category}-${Date.now()}${ext}`;
  const filePath = join(CERT_STORAGE_DIR, safeFileName);

  const maxSort = await db.inspectionCertificate.findFirst({
    where: { pipelineInspectionId: id, category },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  let cert;
  try {
    writeFileSync(filePath, buffer);
    cert = await db.inspectionCertificate.create({
      data: {
        pipelineInspectionId: id,
        category,
        title: certTitle,
        caption,
        fileName: file.name,
        filePath,
        fileSize: file.size,
        mimeType: ALLOWED_EXTENSIONS[ext],
        fileExtension: ext,
        sortOrder: (maxSort?.sortOrder ?? -1) + 1,
        uploadedById: session.id,
        uploadedByName: session.name,
      },
    });
  } catch (e) {
    // Storage or database failure — return the real reason so the editor can
    // show it and the user can retry (previously this surfaced as a blank
    // HTTP 500 with no explanation). Best-effort: don't leave an orphan file
    // on disk when the database write failed.
    try { unlinkSync(filePath); } catch {}
    return NextResponse.json(
      { error: `Could not store the certificate file: ${e instanceof Error ? e.message : "unknown error"}` },
      { status: 500 },
    );
  }

  await recordAudit({
    userId: session.id, userName: session.name,
    action: "CREATE", entity: "InspectionCertificate", entityId: cert.id,
    details: `Uploaded ${category} certificate "${certTitle}" for ${report.reportNumber}`,
  });

  return NextResponse.json(cert, { status: 201 });
}
