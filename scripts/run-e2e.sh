#!/usr/bin/env bash
# Run the Playwright E2E suite without root.
#
# Some VMs (including this project's cloud runner) have Chromium's shared
# libraries missing. This script downloads the missing Ubuntu packages as .deb
# files, extracts them into /tmp/vto-e2e-libs, writes a fontconfig file and runs
# the tests with LD_LIBRARY_PATH/FONTCONFIG_FILE. It never uses sudo and never
# installs into the system directories.
#
# Prerequisites:
#   - API running on E2E_API_URL (default http://127.0.0.1:3001/api/v1)
#   - web dev server running on E2E_BASE_URL (default http://127.0.0.1:3000)
#   - Playwright Chromium installed: pnpm exec playwright install chromium
#
# Usage:
#   scripts/run-e2e.sh            # run all specs
#   scripts/run-e2e.sh roles.spec.ts
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

E2E_BASE_URL="${E2E_BASE_URL:-http://127.0.0.1:3000}"
E2E_API_URL="${E2E_API_URL:-http://127.0.0.1:3001/api/v1}"
LIBS=/tmp/vto-e2e-libs
APT_STATE=/tmp/vto-e2e-apt

probe() {
  local url="$1" name="$2"
  if ! curl -fsS -o /dev/null "$url"; then
    echo "E2E: $name is not reachable at $url" >&2
    echo "Start PostgreSQL, the API and the web server first (see docs/OPERATIONS.md)." >&2
    exit 2
  fi
}
probe "$E2E_API_URL/health" "API"
probe "$E2E_BASE_URL/login" "web"

CHROME="$(node -e "console.log(require('@playwright/test').chromium.executablePath())")"
if [[ ! -x "$CHROME" ]]; then
  echo "E2E: Chromium is not installed. Run: pnpm exec playwright install chromium" >&2
  exit 2
fi

if ldd "$CHROME" 2>/dev/null | grep -q "not found"; then
  echo "E2E: Chromium shared libraries are missing; extracting local copies into $LIBS"
  mkdir -p "$LIBS" "$APT_STATE/etc" "$APT_STATE/state/lists/partial" "$APT_STATE/cache/archives/partial"
  touch "$APT_STATE/state/status"
  printf 'deb http://archive.ubuntu.com/ubuntu noble main universe\ndeb http://archive.ubuntu.com/ubuntu noble-updates main universe\n' > "$APT_STATE/etc/sources.list"
  APT=(apt-get -o "Dir::State=$APT_STATE/state" -o "Dir::Cache=$APT_STATE/cache"
    -o "Dir::Etc::sourcelist=$APT_STATE/etc/sources.list" -o Dir::Etc::sourceparts=/dev/null
    -o "APT::Sandbox::User=$(id -un)")
  "${APT[@]}" update
  (cd "$LIBS" && "${APT[@]}" download \
    libglib2.0-0t64 libnss3 libnspr4 libdbus-1-3 libatk1.0-0t64 libatk-bridge2.0-0t64 \
    libatspi2.0-0t64 libx11-6 libxi6 libxcomposite1 libxdamage1 libxext6 libxfixes3 \
    libxrandr2 libxcb1 libxkbcommon0 libxkbcommon-x11-0 libx11-xcb1 libasound2t64 libgbm1 \
    libpango-1.0-0 libcairo2 libcairo-gobject2 libdrm2 libexpat1 libffi8 libmount1 \
    libselinux1 libblkid1 liblzma5 libpcre2-8-0 libxau6 libxdmcp6 libbsd0 libmd0 \
    libgcrypt20 libgpg-error0 liblz4-1 libsystemd0 libwayland-client0 libwayland-server0 \
    libwayland-cursor0 libwayland-egl1 libcups2t64 libavahi-client3 libavahi-common3 \
    libgnutls30t64 libhogweed6t64 libnettle8t64 libidn2-0 libunistring5 libtasn1-6 \
    libp11-kit0 libcap2 libgraphite2-3 libharfbuzz0b libfreetype6 libfontconfig1 \
    libpng16-16t64 libbrotli1 libpixman-1-0 libxrender1 libfribidi0 libthai0 libdatrie1 \
    libxml2 libicu74 fontconfig fonts-dejavu-core fonts-liberation)
  for deb in "$LIBS"/*.deb; do dpkg-deb -x "$deb" "$LIBS"; done
  printf '<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n  <dir>%s/usr/share/fonts</dir>\n  <cachedir>/tmp/vto-e2e-font-cache</cachedir>\n</fontconfig>\n' "$LIBS" > /tmp/vto-e2e-fonts.conf
  mkdir -p /tmp/vto-e2e-font-cache
  LD_LIBRARY_PATH="$LIBS/usr/lib/x86_64-linux-gnu" FONTCONFIG_FILE=/tmp/vto-e2e-fonts.conf \
    "$LIBS/usr/bin/fc-cache" -f || true
fi

export LD_LIBRARY_PATH="$LIBS/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export FONTCONFIG_FILE=/tmp/vto-e2e-fonts.conf
export E2E_BASE_URL E2E_API_URL
exec pnpm exec playwright test "$@"
