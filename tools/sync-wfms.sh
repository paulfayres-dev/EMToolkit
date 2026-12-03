#!/usr/bin/env bash
# Copy the Wildland Fire Management System (paulfayres-dev/Anchor-Point) into
# wildland/ unchanged, so it runs under the toolkit header on the same site
# (same browser storage, same backup). Run after WFMS changes:
#   tools/sync-wfms.sh ../anchor-point
set -euo pipefail
SRC="${1:-../anchor-point}"
DEST="$(cd "$(dirname "$0")/.." && pwd)/wildland"
[ -f "$SRC/index.html" ] || { echo "No WFMS index.html in $SRC" >&2; exit 1; }
mkdir -p "$DEST/assets/vendor"
cp "$SRC/index.html" "$DEST/index.html"
cp "$SRC"/assets/vendor/* "$DEST/assets/vendor/"
( cd "$SRC" && git rev-parse --short HEAD 2>/dev/null ) > "$DEST/VERSION" || true
echo "WFMS copied to $DEST ($(cat "$DEST/VERSION" 2>/dev/null))"
