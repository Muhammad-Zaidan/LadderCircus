#!/usr/bin/env bash
# Verifies every export of every template:
#  1. PLCopen XML validates against the official TC6 v2.01 schema
#  2. .smbp files keep the exact structure of a project saved by Machine Expert Basic
#  3. Independent emulators run each exported file and must match the app simulator scan for scan
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:-$(mktemp -d)}"
rm -rf "$OUT"; mkdir -p "$OUT"
EXPORT_DIR="$OUT" npx vitest run src/dev --reporter=dot >/dev/null
echo "== PLCopen XML schema"
for f in "$OUT"/plcopen/*.xml; do xmllint --noout --schema tools/verify/tc6_xml_v201.xsd "$f"; done
echo "== .smbp structure"
python3 -I tools/verify/smbp_check.py src/core/export/assets/m221-base.smbp.txt "$OUT/m221"
echo "== CX-Programmer .cxp/.cxt structure"
python3 -I tools/verify/cxt_check.py "$OUT/omron-cxp"
echo "== emulators vs simulator"
python3 -I tools/verify/emulate.py "$OUT"
