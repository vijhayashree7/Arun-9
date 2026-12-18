// PATCH /api/pipeline-inspections/[id]/certificates/[certId] — two modes:
//   • JSON body { caption }            → edit the manually-entered caption
//     (the original behaviour; mirrors the photos caption PUT).
//   • multipart/form-data with "file"  → REPLACE the certificate file in
//     place: the record id, category, title, sortOrder and caption stay
//     untouched so every reference in the report remains valid; only the
//     stored file (and its name/size/type metadata) changes. The old file
//     is removed from disk. (Client request: "Replace" option per
//     certificate.)
const CERT_STORAGE_DIR = join(process.cwd(), "storage", "certificates");
const PATCH_MAX_FILE_SIZE = 50 * 1024 * 1024;
const PATCH_ALLOWED_EXTENSIONS: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; certId: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, certId } = await ctx.params;
  const report = await db.pipelineInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const editableStatuses = ["Draft", "Returned for Revision", "Changes Pending Review"];
  if (!isAdmin && !editableStatuses.includes(report.status)) {
    return NextResponse.json({ error: `Cannot edit certificates on a report in "${report.status}" state.` }, { status: 403 });
  }

  const cert = await db.inspectionCertificate.findUnique({ where: { id: certId } });
  if (!cert || cert.pipelineInspectionId !== id) {
    return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
  }

  const contentType = req.headers.get("content-type") ?? "";

  // ── Replace-file mode (multipart) ──
  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });
    const ext = (file.name.lastIndexOf(".") >= 0
      ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase() : "");
    if (!PATCH_ALLOWED_EXTENSIONS[ext]) {
      return NextResponse.json({ error: `Unsupported format: ${ext}. Allowed: PDF, PNG, JPG, JPEG.` }, { status: 400 });
    }
    if (file.size > PATCH_MAX_FILE_SIZE) {
      return NextResponse.json({ error: "File too large. Maximum: 50 MB." }, { status: 400 });
    }

    const safeReportNumber =
      report.reportNumber.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "report";
    const safeFileName = `${safeReportNumber}-${cert.category}-${Date.now()}${ext}`;
    const newFilePath = join(CERT_STORAGE_DIR, safeFileName);
    const buffer = Buffer.from(await file.arrayBuffer());

    try {
      mkdirSync(CERT_STORAGE_DIR, { recursive: true });
      writeFileSync(newFilePath, buffer);
    } catch (e) {
      return NextResponse.json(
        { error: `Could not store the replacement file: ${e instanceof Error ? e.message : "unknown error"}` },
        { status: 500 },
      );
    }

    // Remove the old file only after the new one is safely on disk.
    if (cert.filePath && existsSync(cert.filePath)) {
      try { unlinkSync(cert.filePath); } catch {}
    }

    const updated = await db.inspectionCertificate.update({
      where: { id: certId },
      data: {
        fileName: file.name,
        filePath: newFilePath,
        fileSize: file.size,
        mimeType: PATCH_ALLOWED_EXTENSIONS[ext],
        fileExtension: ext,
      },
    });

    await recordAudit({
      userId: session.id, userName: session.name,
      action: "UPDATE", entity: "InspectionCertificate", entityId: certId,
      details: `Replaced file of ${cert.category} certificate on ${report.reportNumber} with "${file.name}"`,
    });

    return NextResponse.json(updated);
  }

  // ── Caption mode (JSON, original behaviour) ──
  const body = await req.json().catch(() => ({}));
  const caption = typeof body.caption === "string" ? body.caption.trim() || null : cert.caption;

  const updated = await db.inspectionCertificate.update({
    where: { id: certId },
    data: { caption },
  });

  await recordAudit({
    userId: session.id, userName: session.name,
    action: "UPDATE", entity: "InspectionCertificate", entityId: certId,
    details: `Updated caption of ${cert.category} certificate on ${report.reportNumber}`,
  });

  return NextResponse.json(updated);
}

// DELETE /api/pipeline-inspections/[id]/certificates/[certId] - delete a certificate

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { unlinkSync, existsSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string; certId: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, certId } = await ctx.params;
  const report = await db.pipelineInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const cert = await db.inspectionCertificate.findUnique({ where: { id: certId } });
  if (!cert || cert.pipelineInspectionId !== id) {
    return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
  }

  if (cert.filePath && existsSync(cert.filePath)) {
    try { unlinkSync(cert.filePath); } catch {}
  }

  await db.inspectionCertificate.delete({ where: { id: certId } });

  await recordAudit({
    userId: session.id, userName: session.name,
    action: "DELETE", entity: "InspectionCertificate", entityId: certId,
    details: `Deleted ${cert.category} certificate "${cert.title}" from ${report.reportNumber}`,
  });

  return NextResponse.json({ ok: true });
}
