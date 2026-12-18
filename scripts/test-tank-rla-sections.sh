#!/usr/bin/env bash
# E2E test — Tank RLA NEW sections (API 653 certification, inspection status
# & signature, tank technical data, tank nozzles, tank drawing, auto-save,
# PDF order). Exercises the REAL HTTP API with a logged-in session.
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="http://localhost:3000"
JAR="$(mktemp)"
OUT="$(mktemp -d)"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "  ✓ $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  ✗ $1"; }
check(){ if [ "$2" = "1" ]; then ok "$1"; else bad "$1"; fi }
absorb(){ # read "pass fail" from the LAST line of the captured output
  local p f
  p=$(printf '%s\n' "$1" | tail -n 1 | awk '{print $1}')
  f=$(printf '%s\n' "$1" | tail -n 1 | awk '{print $2}')
  PASS=$((PASS+p)); FAIL=$((FAIL+f))
}

echo "== 1. Login =="
code=$(curl -s -c "$JAR" -o "$OUT/login.json" -w "%{http_code}" -H 'Content-Type: application/json' \
  -d '{"email":"admin@inspections.demo","password":"ArunTech@123"}' "$BASE/api/auth")
check "login HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"

echo "== 2. Create TANK_RLA report =="
CLIENT="cmvw1lel70000q29l6wgpjrqd"; PLANT="cmvw1lel80002q29l7x9ty2ne"; PROVIDER="provider-arun-tech-seed"
RN="TRLA-E2E-$(date +%s)"
code=$(curl -s -b "$JAR" -o "$OUT/create.json" -w "%{http_code}" -H 'Content-Type: application/json' -d @- "$BASE/api/pipeline-inspections" <<JSON
{"clientId":"$CLIENT","plantId":"$PLANT","providerId":"$PROVIDER","reportNumber":"$RN",
 "reportType":"TANK_RLA","inspectionDate":"2026-12-18","status":"Draft","equipmentType":"TANK"}
JSON
)
check "create HTTP 200/201 ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
RID=$(python3 -c "import json;print(json.load(open('$OUT/create.json'))['id'])")
echo "  report id: $RID  number: $RN"

echo "== 3. Upload signature + stamp (content-sniffed images) =="
python3 - "$OUT" <<'PYEOF'
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
Image.new("RGB", (240, 90), (255, 255, 255)).save(f"{out}/sig.png")
im = Image.new("RGB", (160, 160), (255, 255, 255))
d = ImageDraw.Draw(im)
d.ellipse((10, 10, 150, 150), outline=(200, 30, 30), width=4)
im.save(f"{out}/stamp.png")
PYEOF
SIG=$(curl -s -b "$JAR" -F "file=@$OUT/sig.png;type=image/png" -F "kind=signature" "$BASE/api/pipeline-inspections/$RID/tank-rla-image")
STAMP=$(curl -s -b "$JAR" -F "file=@$OUT/stamp.png;type=image/png" -F "kind=stamp" "$BASE/api/pipeline-inspections/$RID/tank-rla-image")
SIGPATH=$(echo "$SIG" | python3 -c "import json,sys;print(json.load(sys.stdin).get('path',''))")
STAMPPATH=$(echo "$STAMP" | python3 -c "import json,sys;print(json.load(sys.stdin).get('path',''))")
check "signature uploaded ($SIGPATH)" "$([[ -n "$SIGPATH" ]] && echo 1 || echo 0)"
check "stamp uploaded ($STAMPPATH)" "$([[ -n "$STAMPPATH" ]] && echo 1 || echo 0)"
SIGQ=$(python3 -c "import urllib.parse;print(urllib.parse.quote('$SIGPATH'))")
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/tank-rla-image?path=$SIGQ")
check "signature GET streams ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"

echo "== 4. Upload tank drawings (PNG + 2-page PDF) =="
python3 - "$OUT" <<'PYEOF'
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
im = Image.new("RGB", (1200, 700), (240, 240, 250))
d = ImageDraw.Draw(im)
d.rectangle((100, 100, 1100, 600), outline=(60, 60, 120), width=3)
im.save(f"{out}/dwg1.png")
PYEOF
OUT="$OUT" node -e 'const P=require("pdfkit"),fs=require("fs");const d=new P({size:"A4"});d.pipe(fs.createWriteStream(process.env.OUT+"/dwg2.pdf"));d.fontSize(40).text("TANK GA DRAWING - page 1",80,300);d.addPage();d.fontSize(40).text("NOZZLE ORIENTATION - page 2",80,300);d.end();'
DWG1=$(curl -s -b "$JAR" -F "file=@$OUT/dwg1.png;type=image/png" "$BASE/api/pipeline-inspections/$RID/drawings")
DWG2=$(curl -s -b "$JAR" -F "file=@$OUT/dwg2.pdf;type=application/pdf" "$BASE/api/pipeline-inspections/$RID/drawings")
L1=$(echo "$DWG1" | python3 -c "import json,sys;print(json.load(sys.stdin).get('linkId',''))")
L2=$(echo "$DWG2" | python3 -c "import json,sys;print(json.load(sys.stdin).get('linkId',''))")
check "drawing 1 (PNG) linked (linkId $L1)" "$([[ -n "$L1" ]] && echo 1 || echo 0)"
check "drawing 2 (PDF) linked (linkId $L2)" "$([[ -n "$L2" ]] && echo 1 || echo 0)"

echo "== 5. PUT tankRlaData blob (all sections) =="
python3 - "$OUT" "$SIGPATH" "$STAMPPATH" "$L1" "$L2" <<'PYEOF'
import json, sys
out, sig, stamp, l1, l2 = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
segs = [
  {"t": "This is to certify that the storage tank described above has been inspected ", "b": True},
  {"t": "in accordance with API 653", "i": True},
  {"t": " and is "},
  {"t": "SUITABLE FOR CONTINUED SERVICE", "c": "#166534", "b": True},
  {"t": " until the next inspection.\n"},
  {"t": "Bullet finding one", "lb": "ul"},
  {"t": "\n"},
  {"t": "Bullet finding two", "lb": "ul"},
  {"t": "\n"},
  {"t": "Numbered follow-up item", "lb": "ol", "j": True},
  {"t": "\n"},
  {"t": "Closing certification paragraph.", "j": "center"},
]
body = "RT1:" + json.dumps({"segs": segs, "meta": {"lh": 1.5, "sp": 1}})
blob = {
  "certification": {
    "dateOfCertification": "2026-12-18",
    "infoFields": [
      {"id": "cf1", "label": "Asset Number", "value": "ATK-1042", "locked": True},
      {"id": "cf2", "label": "Asset Division", "value": "Storage Terminal II", "locked": True},
      {"id": "cf3", "label": "Asset Description", "value": "Vertical Cylindrical Storage Tank", "locked": True},
      {"id": "cf4", "label": "Asset Serial Number", "value": "SN-88231", "locked": True},
      {"id": "cf5", "label": "Tank Client Number", "value": "TCN-556", "locked": True},
      {"id": "cf6", "label": "Service", "value": "Crude Oil Storage", "locked": True},
      {"id": "cf7", "label": "Location", "value": "Valsad, Gujarat", "locked": True},
      {"id": "cf8", "label": "Owner", "value": "Atul Ltd", "locked": True},
      {"id": "cf9", "label": "Agent", "value": "Mr. R. Sharma", "locked": False},
      {"id": "cf10", "label": "Reference Document", "value": "API 653 5th Ed.", "locked": False},
    ],
    "body": body,
  },
  "status": {
    "statement": "The tank was externally and internally inspected per API 653; remaining life computed from UT thickness readings.",
    "rows": [
      {"id": "sr1", "particulars": "Present Inspection Status", "details": "SUITABLE FOR CONTINUED SERVICE", "locked": True},
      {"id": "sr2", "particulars": "Next Inspection Interval", "details": "10 years (API 653 Table 4.3)", "locked": True},
      {"id": "sr3", "particulars": "One Year Follow-up UT Inspection", "details": "Required at critical courses", "locked": True},
      {"id": "sr4", "particulars": "Remaining Life of Tank", "details": "18.5 years", "locked": True},
      {"id": "sr5", "particulars": "Corrosion Rate Basis", "details": "10-year history average", "locked": False},
    ],
  },
  "signature": {
    "inspectorName": "A. Inspector", "designation": "Senior Inspection Engineer",
    "certificateNumber": "API-653-CERT-104", "signaturePath": sig, "stampPath": stamp,
    "sigScale": 1.2, "stampScale": 0.8,
  },
  "tech": {
    "tankNumber": "TK-1042", "tankDescription": "Crude Oil Storage Tank", "tankCapacity": "5000 KL",
    "fluidHandled": "Crude Oil", "moc": "Carbon Steel (SA 516 Gr 70)",
    "corrosionAllowance": "__custom__", "corrosionAllowanceCustom": "1.5",
    "jointEfficiency": "__custom__", "jointEfficiencyCustom": "0.85",
    "designPressure": "Atmospheric", "designPressureUnit": "bar",
    "operatingPressure": "", "operatingPressureUnit": "bar",
    "designTemperature": "90", "operatingTemperature": "65",
    "tankOuterDiameter": "24.5", "tankHeight": "12.8",
    "shellThicknesses": [
      {"id": "sh1", "label": "Shell 1", "thickness": "12"},
      {"id": "sh2", "label": "Shell 2", "thickness": "10"},
      {"id": "sh3", "label": "Shell 3", "thickness": "8"},
      {"id": "sh4", "label": "Shell 4", "thickness": "7"},
    ],
    "roofThickness": "6", "bottomPlateThickness": "8", "specificGravity": "0.89",
    "assetPosition": "Vertical", "designCode": "API 650",
  },
  "nozzles": [
    {"id": "n1", "nozzleNo": "N1", "description": "Inlet", "descriptionCustom": "", "size": "8\u2033", "sizeCustom": "", "schedule": "Sch. 40", "scheduleCustom": "", "thickness": "8.56"},
    {"id": "n2", "nozzleNo": "N2", "description": "Outlet", "descriptionCustom": "", "size": "10\u2033", "sizeCustom": "", "schedule": "STD", "scheduleCustom": "", "thickness": "9.11"},
    {"id": "n3", "nozzleNo": "N6A", "description": "__custom__", "descriptionCustom": "Firewater Foam Connection", "size": "6\u2033", "sizeCustom": "", "schedule": "Sch. 80", "scheduleCustom": "", "thickness": "7.44"},
    {"id": "n4", "nozzleNo": "N3", "description": "Drain", "descriptionCustom": "", "size": "3\u2033", "sizeCustom": "", "schedule": "__custom__", "scheduleCustom": "Sch. 160", "thickness": "5.9"},
  ],
  "drawingOrder": [l2, l1],
}
payload = {"tankRlaData": json.dumps(blob)}
json.dump(payload, open(f"{out}/putbody.json", "w"))
print("blob built")
PYEOF
code=$(curl -s -b "$JAR" -o "$OUT/put.json" -w "%{http_code}" -X PUT -H 'Content-Type: application/json' \
  --data-binary "@$OUT/putbody.json" "$BASE/api/pipeline-inspections/$RID")
check "PUT tankRlaData HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"

echo "== 6. Reopen report (GET) — persistence check =="
curl -s -b "$JAR" -o "$OUT/get.json" "$BASE/api/pipeline-inspections/$RID"
absorb "$(python3 - "$OUT/get.json" "$L2" "$L1" <<'PYEOF'
import json, sys, os
r = json.load(open(sys.argv[1]))
l2, l1 = sys.argv[2], sys.argv[3]
blob = json.loads(r.get("tankRlaData") or "{}")
checks = {
  "blob persisted": bool(r.get("tankRlaData")),
  "info field Agent": any(f.get("label") == "Agent" and f.get("value") == "Mr. R. Sharma" for f in blob.get("certification", {}).get("infoFields", [])),
  "date of certification": blob.get("certification", {}).get("dateOfCertification") == "2026-12-18",
  "RT1 body kept": str(blob.get("certification", {}).get("body", "")).startswith("RT1:"),
  "status row 5": len(blob.get("status", {}).get("rows", [])) == 5,
  "signature path": (blob.get("signature", {}).get("signaturePath") or "").endswith(".png"),
  "sig scale": blob.get("signature", {}).get("sigScale") == 1.2,
  "custom CA": blob.get("tech", {}).get("corrosionAllowanceCustom") == "1.5",
  "custom JE": blob.get("tech", {}).get("jointEfficiencyCustom") == "0.85",
  "4 shells": len(blob.get("tech", {}).get("shellThicknesses", [])) == 4,
  "4 nozzles": len(blob.get("nozzles", [])) == 4,
  "custom nozzle desc": any(n.get("descriptionCustom") == "Firewater Foam Connection" for n in blob.get("nozzles", [])),
  "drawing order": blob.get("drawingOrder") == [l2, l1],
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 7. Download PDF and verify section order =="
code=$(curl -s -b "$JAR" -o "$OUT/report.pdf" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/pdf")
check "PDF HTTP 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
pdftotext -layout "$OUT/report.pdf" "$OUT/report.txt" 2>/dev/null
PAGES=$(pdfinfo "$OUT/report.pdf" 2>/dev/null | awk '/^Pages/{print $2}')
echo "  PDF pages: $PAGES"
absorb "$(python3 - "$OUT/report.txt" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
def pos(s): return t.find(s)
checks = [
  ("cert heading", "API 653 SUITABILITY FOR CONTINUED SERVICE CERTIFICATION"),
  ("to whom line", "To whom so ever it may concern"),
  ("date label", "Date of Certification"),
  ("asset line", "Asset Number:"),
  ("custom cert field", "Agent:"),
  ("cert body bold text", "This is to certify that the storage tank"),
  ("green colour run", "SUITABLE FOR CONTINUED SERVICE"),
  ("status heading", "Inspection Status and Inspector Signature"),
  ("status row", "Present Inspection Status"),
  ("followup row", "One Year Follow-up UT Inspection"),
  ("result heading", "Result and Conclusion"),
  ("observation heading", "Observation and Summary"),
  ("tech heading", "Tank Technical Data"),
  ("tank number row", "TK-1042"),
  ("ca custom", "1.5 mm"),
  ("je custom", "0.85"),
  ("shell rows", "Shell 4"),
  ("nozzle heading", "Tank Nozzle Data"),
  ("nozzle custom desc", "Firewater Foam Connection"),
  ("nozzle custom sched", "Sch. 160"),
  ("drawing heading", "Tank Drawing"),
  ("reference standard", "Reference Standard"),
  ("scope", "Scope of Inspection"),
  ("signature name", "Name: A. Inspector"),
  ("certificate no", "Certificate No.: API-653-CERT-104"),
]
p = f = 0
for name, s in checks:
    v = pos(s) >= 0
    p += 1 if v else 0; f += 0 if v else 1
    print(("  ✓ " if v else "  ✗ ") + name, file=sys.stderr)
order_ok = (pos("API 653 SUITABILITY") < pos("Inspection Status and Inspector Signature")
            < pos("Result and Conclusion") < pos("Observation and Summary")
            < pos("Tank Technical Data") < pos("Tank Nozzle Data") < pos("Tank Drawing")
            < pos("Reference Standard") < pos("Scope of Inspection"))
p += 1 if order_ok else 0; f += 0 if order_ok else 1
print(("  ✓ " if order_ok else "  ✗ ") + "section order 1..9", file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"
cp "$OUT/report.pdf" /home/z/my-project/Arun-6/scripts/e2e-report.pdf
cp "$OUT/report.txt" /home/z/my-project/Arun-6/scripts/e2e-report.txt 2>/dev/null || true
echo "== DONE pass=$PASS fail=$FAIL — report id $RID — pdf $OUT/report.pdf =="
echo "$RID" > /home/z/my-project/Arun-6/scripts/e2e-report-id.txt
