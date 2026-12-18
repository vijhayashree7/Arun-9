// ─── Tank RLA — Inspector Signature / Stamp image upload (TANK_RLA) ───
// POST /api/pipeline-inspections/[id]/tank-rla-image
//   multipart/form-data: file + kind ("signature" | "stamp").
//   Stores the image under storage/tank-rla/ and returns { ok, path } —
//   the path is persisted inside the report's tankRlaData JSON blob by the
//   editor's autosave (the blob PUT is the single source of truth).
//   Replacing an image deletes the previous file (same semantics as the
//   tracked kinds of the standalone Tank RLA upload route).
//
// GET /api/pipeline-inspections/[id]/tank-rla-image?path=…
//   Streams a stored tank-rla image back for the editor preview
//   (storage/ is not statically served) — used via AuthImage.

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { writeFileSync, mkdirSync, unlinkSync, existsSync, readFileSync, realpathSync, statSync } from "fs";
import { join, dirname, extname } from "path";
import { WORKSPACE_ROOT } from "@/lib/workspace-root";

const TANK_RLA_STORAGE_DIR = `${WORKSPACE_ROOT}/storage/tank-rla`;
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — signature / stamp images
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

type ImageKind = "signature" | "stamp";
const KINDS: ImageKind[] = ["signature", "stamp"];

function kindFrom(value: string | null): ImageKind | null {
  return KINDS.includes(value as ImageKind) ? (value as ImageKind) : null;
}

/** Symlink-aware containment check (same technique as the other routes). */
function insideTankRlaStorage(p: string): boolean {
  if (!p || !p.includes("/")) return false;
  try {
    const realDir = realpathSync(TANK_RLA_STORAGE_DIR);
    const real = realpathSync(dirname(p));
    return real === realDir || real.startsWith(realDir + "/");
  } catch {
    return false;
  }
}

/** Resolve which tank-rla image path the report's blob currently records. */
function storedPathFor(blob: unknown, kind: ImageKind): string | null {
  const sig = (blob as { signature?: Record<string, unknown> } | null)?.signature;
  const raw = kind === "signature" ? sig?.signaturePath : sig?.stampPath;
  const s = String(raw ?? "");
  return s && insideTankRlaStorage(s) ? s : null;
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const report = await db.pipelineInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Only editable reports accept new uploads.
  const editableStatuses = ["Draft", "Returned for Revision", "Changes Pending Review"];
  if (!isAdmin && !editableStatuses.includes(report.status)) {
    return NextResponse.json(
      { error: `Cannot upload images to a report in "${report.status}" state.` },
      { status: 403 },
    );
  }

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const kind = kindFrom(
    typeof formData.get("kind") === "string" ? String(formData.get("kind")) : null,
  );

  if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });
  if (!kind) {
    return NextResponse.json({ error: `Invalid kind. Allowed: ${KINDS.join(", ")}` }, { status: 400 });
  }
  if (!ALLOWED_MIME.includes(file.type)) {
    return NextResponse.json(
      { error: `Unsupported file type: ${file.type}. Allowed: JPEG, PNG, WebP, GIF.` },
      { status: 400 },
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File too large (max ${Math.round(MAX_BYTES / (1024 * 1024))} MB).` },
      { status: 400 },
    );
  }

  // Content sniffing — declared type and actual bytes must agree.
  const buffer = Buffer.from(await file.arrayBuffer());
  let sniffed: string | null = null;
  if (buffer.length >= 12) {
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) sniffed = "image/jpeg";
    else if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) sniffed = "image/png";
    else if (buffer.toString("ascii", 0, 4) === "GIF8") sniffed = "image/gif";
    else if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") sniffed = "image/webp";
  }
  if (!sniffed || sniffed !== file.type) {
    return NextResponse.json(
      { error: `File content does not match its declared type (${file.type}). Upload rejected.` },
      { status: 400 },
    );
  }

  // Replace semantics: the previous file recorded in the blob is deleted.
  let previous: { path: string; ext: string } | null = null;
  try {
    const blob = report.tankRlaData ? JSON.parse(report.tankRlaData) : null;
    const prevPath = storedPathFor(blob, kind);
    if (prevPath && existsSync(prevPath)) previous = { path: prevPath, ext: extname(prevPath) };
  } catch { /* malformed blob — nothing to replace */ }

  mkdirSync(TANK_RLA_STORAGE_DIR, { recursive: true });
  const ext = EXT_BY_MIME[file.type] ?? "jpg";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, -1);
  const safeReportNumber = report.reportNumber.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const fileName = `${safeReportNumber}_trla-${kind}_${stamp}.${ext}`;
  const filePath = join(TANK_RLA_STORAGE_DIR, fileName);
  writeFileSync(filePath, buffer);

  // The previous file is removed only AFTER the new one is safely on disk.
  if (previous && previous.path !== filePath) {
    try { unlinkSync(previous.path); } catch { /* already gone */ }
  }

  await recordAudit({
    userId: session.id,
    userName: session.name,
    action: "UPLOAD",
    entity: "PipelineInspection",
    entityId: id,
    details: `Uploaded Tank RLA ${kind} image to report ${report.reportNumber}`,
  });

  return NextResponse.json({ ok: true, kind, path: filePath });
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const report = await db.pipelineInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const requested = req.nextUrl.searchParams.get("path") ?? "";
  if (!insideTankRlaStorage(requested) || !existsSync(requested)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  const size = statSync(requested).size;
  const mime = MIME_BY_EXT[extname(requested).slice(1).toLowerCase()] ?? "application/octet-stream";
  const bytes = readFileSync(requested);
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(size),
      "Cache-Control": "private, max-age=60",
    },
  });
}
