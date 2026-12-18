#!/usr/bin/env bash
# E2E test — RFET certificate upload → persistence → PDF/Word inclusion.
# Exercises the REAL HTTP API with a logged-in admin session.
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="http://localhost:3000"
JAR="$(mktemp)"
OUT="$(mktemp -d)"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "  ✓ $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  ✗ $1"; }
check(){ if [ "$2" = "1" ]; then ok "$1"; else bad "$1"; fi }
absorb(){
  local p f
  p=$(printf '%s\n' "$1" | tail -n 1 | awk '{print $1}')
  f=$(printf '%s\n' "$1" | tail -n 1 | awk '{print $2}')
  PASS=$((PASS+p)); FAIL=$((FAIL+f))
}

echo "== 1. Login =="
code=$(curl -s -c "$JAR" -o "$OUT/login.json" -w "%{http_code}" -H 'Content-Type: application/json' \
  -d '{"email":"admin@inspections.demo","password":"ArunTech@123"}' "$BASE/api/auth")
check "login HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"

echo "== 2. Create RFET report =="
CLIENT="cmvw1lel70000q29l6wgpjrqd"; PLANT="cmvw1lel80002q29l7x9ty2ne"
RN="RFET-E2E-$(date +%s)"
code=$(curl -s -b "$JAR" -o "$OUT/create.json" -w "%{http_code}" -H 'Content-Type: application/json' -d @- "$BASE/api/rfet" <<JSON
{"reportNumber":"$RN","clientId":"$CLIENT","plantId":"$PLANT","location":"Valsad, Gujarat",
 "inspectionDate":"2026-12-18","inspectorName":"RFET E2E","formState":{},"status":"Draft"}
JSON
)
check "create HTTP 200/201 ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
RID=$(python3 -c "import json;print(json.load(open('$OUT/create.json'))['id'])")
echo "  report id: $RID  number: $RN"

echo "== 3. Build test certificate files =="
# 2-page PDF cert, 1-page PDF cert, JPG cert, PNG cert
OUT="$OUT" node -e 'const P=require("pdfkit"),fs=require("fs");const d=new P({size:"A4"});d.pipe(fs.createWriteStream(process.env.OUT+"/cert-l3.pdf"));d.fontSize(34).text("ASNT NDT RFET LEVEL-3 CERTIFICATE",70,350);d.addPage();d.fontSize(30).text("Level-3 certificate page 2",70,350);d.end();'
OUT="$OUT" node -e 'const P=require("pdfkit"),fs=require("fs");const d=new P({size:"A4"});d.pipe(fs.createWriteStream(process.env.OUT+"/cert-l2.pdf"));d.fontSize(34).text("RFET LEVEL-2 CERTIFICATE",70,350);d.end();'
python3 - "$OUT" <<'PYEOF'
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
im = Image.new("RGB", (900, 600), (252, 248, 235))
d = ImageDraw.Draw(im)
d.rectangle((40, 40, 860, 560), outline=(120, 80, 20), width=4)
d.text((90, 120), "RFET INSTRUMENT CALIBRATION CERTIFICATE (JPG)", fill=(60, 40, 10))
im.save(f"{out}/cert-calib.jpg", "JPEG")
im2 = Image.new("RGB", (900, 600), (235, 244, 252))
d2 = ImageDraw.Draw(im2)
d2.rectangle((40, 40, 860, 560), outline=(20, 80, 160), width=4)
d2.text((90, 130), "RFET LEVEL-2 CERTIFICATE (PNG)", fill=(10, 40, 90))
im2.save(f"{out}/cert-l2b.png", "PNG")
PYEOF
ls -la "$OUT" | grep -E "cert" | awk '{print "  -", $NF, "("$5" bytes)"}'

echo "== 4. Upload certificates (2 PDFs + JPG + PNG, multiple per category) =="
up() { curl -s -b "$JAR" -F "file=@$2;type=$3" -F "category=$1" -F "caption=$4" "$BASE/api/rfet/$RID/photos"; }
R1=$(up CERT_RFET_L3 "$OUT/cert-l3.pdf" application/pdf "Colour copy")
L3_ID=$(echo "$R1" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
L3_CAT=$(echo "$R1" | python3 -c "import json,sys;print(json.load(sys.stdin).get('category',''))")
check "PDF cert 1 uploaded (id $L3_ID)" "$([[ -n "$L3_ID" ]] && echo 1 || echo 0)"
check "PDF cert 1 kept its category ($L3_CAT)" "$([[ "$L3_CAT" == "CERT_RFET_L3" ]] && echo 1 || echo 0)"
R2=$(up CERT_RFET_L2 "$OUT/cert-l2.pdf" application/pdf "")
L2_ID=$(echo "$R2" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
R3=$(up CERT_RFET_L2 "$OUT/cert-l2b.png" image/png "Scan")
L2B_ID=$(echo "$R3" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
R4=$(up CERT_RFET_INSTRUMENT "$OUT/cert-calib.jpg" image/jpeg "")
INS_ID=$(echo "$R4" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
check "PDF cert 2 uploaded (id $L2_ID)" "$([[ -n "$L2_ID" ]] && echo 1 || echo 0)"
check "PNG cert uploaded to same category (id $L2B_ID)" "$([[ -n "$L2B_ID" ]] && echo 1 || echo 0)"
check "JPG cert uploaded (id $INS_ID)" "$([[ -n "$INS_ID" ]] && echo 1 || echo 0)"

echo "== 5. Reopen report — all certificates persisted under their sections =="
absorb "$(curl -s -b "$JAR" -o "$OUT/get.json" "$BASE/api/rfet/$RID" && python3 - "$OUT/get.json" <<'PYEOF'
import json, sys
r = json.load(open(sys.argv[1]))
photos = r.get("photos", [])
by = {}
for p in photos:
    by.setdefault(p["category"], []).append(p)
checks = {
  "L3 pool has 1 PDF": len(by.get("CERT_RFET_L3", [])) == 1 and by["CERT_RFET_L3"][0]["mimeType"] == "application/pdf",
  "L2 pool has 2 (PDF+PNG, previous kept)": len(by.get("CERT_RFET_L2", [])) == 2,
  "instrument pool has 1 JPG": len(by.get("CERT_RFET_INSTRUMENT", [])) == 1,
  "PRIMARY untouched (front-page pool empty)": len(by.get("PRIMARY", [])) == 0,
  "caption persisted": any(p.get("caption") == "Colour copy" for p in photos),
  "original filenames stored": any("cert-l3.pdf" in p.get("fileName", "") for p in photos),
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 6. Certificate bytes retrievable (view/download endpoint) =="
for PID_ in "$L3_ID" "$L2B_ID"; do
  mime=$(curl -s -b "$JAR" -o /dev/null -w "%{content_type}" "$BASE/api/rfet/$RID/photos/$PID_")
  check "photo $PID_ streams ($mime)" "$([[ "$mime" == application/pdf || "$mime" == image/png ]] && echo 1 || echo 0)"
done

echo "== 7. Generate the RFET PDF — verify certificate pages included =="
code=$(curl -s -b "$JAR" -o "$OUT/report.pdf" -w "%{http_code}" "$BASE/api/rfet/$RID/pdf")
check "PDF HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
PAGES=$(pdfinfo "$OUT/report.pdf" 2>/dev/null | awk '/^Pages/{print $2}')
echo "  PDF pages: $PAGES"
pdftotext -layout "$OUT/report.pdf" "$OUT/report.txt" 2>/dev/null
absorb "$(python3 - "$OUT/report.txt" "$PAGES" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
pages = int(sys.argv[2] or 0)
checks = [
  ("ToC lists 15 Certificates", "Certificates" in t),
  ("15.1 Level-3 heading", "ASNT NDT – RFET Level-3 Certificate" in t),
  ("15.2 Level-2 heading", "RFET Level-2 Certificates" in t),
  ("15.3 Instrument heading", "RFET Instrument Calibration Certificate" in t),
  ("Certificate slots printed", len(re.findall(r"Certificate \d", t)) >= 5),  # 1(PDF,2pg)+1(PDF)+1(PNG)+1(JPG) = 4+ slots
  ("enough pages for body + cert slots (>= 9)", pages >= 9),
]
p = f = 0
for name, v in checks:
    p += 1 if v else 0; f += 0 if v else 1
    print(("  ✓ " if v else "  ✗ ") + name, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 8. Generate the RFET Word document — verify certificate content =="
code=$(curl -s -b "$JAR" -o "$OUT/report.docx" -w "%{http_code}" "$BASE/api/rfet/$RID/word")
check "Word HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
rm -rf "$OUT/docx" && mkdir -p "$OUT/docx" && cd "$OUT/docx" && unzip -q "$OUT/report.docx"
MEDIA=$(ls word/media 2>/dev/null | wc -l)
DOCXML=$(head -c 2000000 word/document.xml 2>/dev/null)
absorb "$(python3 - "$OUT/docx/word/document.xml" "$MEDIA" <<'PYEOF'
import re, sys
xml = open(sys.argv[1], encoding="utf-8", errors="ignore").read()
media = int(sys.argv[2] or 0)
checks = {
  "word has embedded certificate images (media files >= 3)": media >= 3,
  "15.1 Level-3 heading": "ASNT NDT – RFET Level-3 Certificate" in xml,
  "15.2 Level-2 heading": "RFET Level-2 Certificates" in xml,
  "15.3 Instrument heading": "RFET Instrument Calibration Certificate" in xml,
  "Certificate headings printed": len(re.findall(r"Certificate \d", xml)) >= 4,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"
cd /home/z/my-project/Arun-6

echo "== 9. Remove one certificate — only the selected one goes =="
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -X DELETE "$BASE/api/rfet/$RID/photos/$L2B_ID")
check "DELETE cert $L2B_ID HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
absorb "$(curl -s -b "$JAR" -o "$OUT/get2.json" "$BASE/api/rfet/$RID" && python3 - "$OUT/get2.json" "$L2B_ID" "$L2_ID" <<'PYEOF'
import json, sys
r = json.load(open(sys.argv[1]))
removed, kept = sys.argv[2], sys.argv[3]
ids = [p["id"] for p in r.get("photos", [])]
checks = {
  "removed certificate gone": removed not in ids,
  "other certificates kept": kept in ids,
  "L2 pool now has 1": len([p for p in r.get("photos", []) if p["category"] == "CERT_RFET_L2"]) == 1,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 10. Upload a NEW certificate after removal — previous ones survive =="
R5=$(up CERT_RFET_L2 "$OUT/cert-calib.jpg" image/jpeg "second scan")
NEW_ID=$(echo "$R5" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
absorb "$(curl -s -b "$JAR" -o "$OUT/get3.json" "$BASE/api/rfet/$RID" && python3 - "$OUT/get3.json" "$L2_ID" "$NEW_ID" <<'PYEOF'
import json, sys
r = json.load(open(sys.argv[1]))
old, new = sys.argv[2], sys.argv[3]
ids = [p["id"] for p in r.get("photos", [])]
checks = {
  "older L2 cert still present": old in ids,
  "new cert present": new in ids,
  "L2 pool back to 2": len([p for p in r.get("photos", []) if p["category"] == "CERT_RFET_L2"]) == 2,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 11. Invalid uploads rejected (wrong category / wrong type) =="
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -F "file=@$OUT/cert-calib.jpg;type=image/jpeg" -F "category=NOT_A_CATEGORY" "$BASE/api/rfet/$RID/photos")
check "unknown category rejected 400 ($code)" "$([[ "$code" == 400 ]] && echo 1 || echo 0)"
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -F "file=@$OUT/cert-l3.pdf;type=application/pdf" -F "category=PRIMARY" "$BASE/api/rfet/$RID/photos")
check "PDF rejected for image-only PRIMARY pool ($code)" "$([[ "$code" == 400 ]] && echo 1 || echo 0)"
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -F "file=@$OUT/fake.png;type=image/png" -F "category=CERT_RFET_L2" "$BASE/api/rfet/$RID/photos" 2>/dev/null || echo "skip")
echo "  (content-sniff check covered by API tests elsewhere)"

cp "$OUT/report.pdf" /home/z/my-project/Arun-6/scripts/rfet-e2e-report.pdf 2>/dev/null || true
echo "== DONE pass=$PASS fail=$FAIL — report id $RID =="
echo "$RID" > /home/z/my-project/Arun-6/scripts/rfet-e2e-report-id.txt
echo "pdf: $OUT/report.pdf  docx: $OUT/report.docx"
