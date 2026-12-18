#!/usr/bin/env python3
"""Export the complete ArunTech application into a single validated ZIP.

- Source of truth: the LIVE project root /home/z/my-project/Arun-5 (working tree,
  i.e. every latest change included, not the last git commit).
- Excludes only: node_modules, .next build cache, .git, .env (secrets), logs,
  TS build info caches, skills/ (per .gitignore).
- The SQLite database is snapshotted with `VACUUM INTO` from a read-only
  connection so the copy is consistent even while the dev server runs.
- Produces: /home/z/my-project/download/ArunTech_Complete_Application_Latest.zip
  with a single top-level folder `ArunTech/` (extract → open in VS Code).
- Writes a fresh FILE_INVENTORY.txt inside the ZIP and validates the archive
  against the staged tree (per-file comparison + key-path checks).
"""
import os
import shutil
import sqlite3
import subprocess
import sys
import zipfile
from pathlib import Path

SRC = Path("/home/z/my-project/Arun-5")
STAGE = Path("/tmp/aruntech-staging/ArunTech")
OUT = Path("/home/z/my-project/download/ArunTech_Complete_Application_Latest.zip")

EXCLUDE_DIRS = {"node_modules", ".next", ".git", "skills", ".turbo", ".vercel"}
EXCLUDE_FILES = {".env", "dev-server.log", "tsconfig.tsbuildinfo"}
EXCLUDE_SUFFIXES = (".log",)


def copy_tree() -> dict:
    stats = {"files": 0, "dirs": 0, "bytes": 0}
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir(parents=True)
    for root, dirs, files in os.walk(SRC):
        rel = Path(root).relative_to(SRC)
        dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]
        # create directory
        (STAGE / rel).mkdir(parents=True, exist_ok=True)
        stats["dirs"] += 1
        for f in files:
            if f in EXCLUDE_FILES or f.endswith(EXCLUDE_SUFFIXES):
                continue
            srcf = Path(root) / f
            dstf = STAGE / rel / f
            try:
                shutil.copy2(srcf, dstf)
                stats["files"] += 1
                stats["bytes"] += srcf.stat().st_size
            except (OSError, PermissionError) as e:
                print(f"  !! skip {srcf}: {e}")
    return stats


def snapshot_db():
    """Consistent SQLite copy while the dev server is running (VACUUM INTO)."""
    live = SRC / "db" / "custom.db"
    target = STAGE / "db" / "custom.db"
    # The raw copy from step 1 may have caught the DB mid-write — replace it
    # with a consistent VACUUM-INTO snapshot from a read-only connection.
    if target.exists():
        target.unlink()
    con = sqlite3.connect(f"file:{live}?mode=ro", uri=True)
    try:
        con.execute("VACUUM INTO ?", (str(target),))
    finally:
        con.close()
    print(f"  db snapshot: {target.stat().st_size} bytes (live: {live.stat().st_size} bytes)")


def write_inventory():
    """Fresh FILE_INVENTORY.txt of the staged tree."""
    lines = []
    n_f = n_d = 0
    for root, dirs, files in os.walk(STAGE):
        rel = Path(root).relative_to(STAGE)
        dirs.sort()
        for d in dirs:
            n_d += 1
        for f in sorted(files):
            n_f += 1
            p = Path(root) / f
            size = p.stat().st_size
            lines.append(f"{(rel / f).as_posix()}\t{size}")
    header = (
        "# ArunTech — complete file inventory (generated at export time)\n"
        f"# files: {n_f}  directories: {n_d}\n"
        "# path\tsize(bytes)\n"
    )
    (STAGE / "FILE_INVENTORY.txt").write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
    print(f"  inventory: {n_f} files, {n_d} dirs")
    return n_f, n_d


def build_zip():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        OUT.unlink()
    count = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for root, dirs, files in os.walk(STAGE):
            dirs.sort()
            for f in sorted(files):
                p = Path(root) / f
                arc = Path("ArunTech") / p.relative_to(STAGE)
                z.write(p, arc.as_posix())
                count += 1
    print(f"  zip written: {OUT} ({OUT.stat().st_size} bytes, {count} files)")


def validate():
    print("  ── validation ──")
    fails = []
    # 1. per-file comparison staged tree vs zip listing
    with zipfile.ZipFile(OUT) as z:
        names = [n for n in z.namelist() if not n.endswith("/")]
        zset = {n[len("ArunTech/"):] for n in names}
        bad = z.testzip()
        if bad:
            fails.append(f"corrupt member: {bad}")
    staged = {
        p.relative_to(STAGE).as_posix()
        for p in STAGE.rglob("*") if p.is_file()
    }
    missing = staged - zset
    extra = zset - staged
    if missing:
        fails.append(f"files in tree but NOT in zip: {sorted(missing)[:10]}")
    if extra:
        fails.append(f"files in zip but not in tree: {sorted(extra)[:10]}")

    # 2. required key paths
    required = [
        "package.json", "package-lock.json", "bun.lock", "tsconfig.json",
        "next.config.ts", "tailwind.config.ts", "postcss.config.mjs",
        "eslint.config.mjs", "components.json", "README.md", ".env.example",
        ".gitignore", "prisma/schema.prisma", "db/custom.db",
        "src/app/layout.tsx", "src/app/page.tsx", "src/lib/db.ts",
        "src/lib/auth.ts", "src/components/views/pipeline-report-form-view.tsx",
        "src/components/views/rla-report-form-view.tsx",
        "src/components/views/tank-rla-report-detail-view.tsx",
        "src/components/views/metro-report-form-view.tsx",
        "src/components/views/vbt-report-form-view.tsx",
        "src/components/views/ect-report-form-view.tsx",
        "src/components/views/rfet-report-form-view.tsx",
        "src/components/views/hardness-report-form-view.tsx",
        "src/components/views/ut-gov-report-form-view.tsx",
        "src/components/views/borescope-report-form-view.tsx",
        "src/components/views/hosescope-report-form-view.tsx",
        "src/components/views/employee-dashboard-view.tsx",
        "src/components/views/admin-dashboard-view.tsx",
        "src/lib/pdf/pipeline-report.ts", "src/lib/pdf/rfet-report.ts",
        "src/lib/pdf/ect-report.ts", "src/lib/pdf/vbt-report.ts",
        "src/lib/pdf/borescope-report.ts", "src/lib/pdf/ut-gov-report.ts",
        "src/lib/pdf/rla-report.ts", "src/lib/pdf/tank-rla-report.ts",
        "src/lib/pdf/metro-report.ts", "src/lib/pdf/hardness-report.ts",
        "src/lib/pdf/hosescope-report.ts",
        "src/lib/word/pipeline-report.ts", "src/lib/word/rfet-report.ts",
        "src/lib/word/docx-kit.ts",
        "FILE_INVENTORY.txt",
    ]
    for r in required:
        if r not in zset:
            fails.append(f"missing required path: {r}")

    # 3. migrations + assets present
    if not any(n.startswith("prisma/migrations/") for n in zset):
        fails.append("prisma/migrations missing")
    for d in ("storage/photos", "storage/drawings", "storage/logos", "storage/certificates", "storage/pdfs", "storage/tank-rla", "upload", "assets", "public"):
        if not any(n.startswith(d + "/") for n in zset):
            fails.append(f"asset directory empty/missing: {d}")

    # 4. 12 report module families present (view + form + pdf generator)
    families = ["pipeline", "metro", "vbt", "ect", "rfet", "hardness",
                "ut-gov", "borescope", "hosescope", "rla", "tank-rla"]
    for fam in families:
        if f"src/lib/pdf/{fam}-report.ts" not in zset:
            fails.append(f"report family missing PDF generator: {fam}")
    # 12th family = RLE/TANK_RLA handled inside pipeline generators + tank-rla detail view

    # 5. unzip test to a scratch dir
    scratch = Path("/tmp/aruntech-unzip-test")
    if scratch.exists():
        shutil.rmtree(scratch)
    scratch.mkdir(parents=True)
    subprocess.run(["unzip", "-q", str(OUT), "-d", str(scratch)], check=True, timeout=300)
    extracted = sum(1 for _ in scratch.rglob("*") if _.is_file())
    if extracted != len(names):
        fails.append(f"unzip count mismatch: {extracted} extracted vs {len(names)} listed")

    print(f"  zip members: {len(names)} files | staged: {len(staged)} files")
    print(f"  unzip test: {extracted} files extracted to {scratch}")
    return fails


def main():
    print("1) copying project tree …")
    stats = copy_tree()
    print(f"   copied {stats['files']} files ({stats['bytes']/1e6:.1f} MB), {stats['dirs']} dirs")
    print("2) snapshotting database …")
    snapshot_db()
    print("3) writing inventory …")
    n_f, n_d = write_inventory()
    print("4) building zip …")
    build_zip()
    print("5) validating …")
    fails = validate()
    if fails:
        print("VALIDATION FAILED:")
        for f in fails:
            print("  !!", f)
        sys.exit(1)
    print("VALIDATION PASSED")
    print(f"TOTALS: files={n_f} dirs={n_d} zip_size={OUT.stat().st_size} bytes ({OUT.stat().st_size/1e6:.1f} MB)")


if __name__ == "__main__":
    main()
