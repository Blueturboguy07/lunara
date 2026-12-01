#!/usr/bin/env bash
# iOS simulator: Sign in with publik runs in a frame INSIDE the app, and no browser opens (CI only).
#
# The test-hooks app points at a fake publik on this computer (fake-publik.mjs). With
# PUBLIK_TEST_SIGN_IN=1 the gate presses "Sign in with publik" once by itself, so the app shows
# publik's embedded sign-in page (/embed/claim/<CODE>) in its frame. The fake page "signs in"
# a few seconds after it loads, posts {source:"publik", type:"done"} to the app and moves to
# /embed/done. Before that it posts one message from another source, which the app must ignore.
# The test passes when:
#   - the fake publik served /embed/claim with Sec-Fetch-Dest "iframe" (not "document": a browser);
#   - the app never asked for an old browser sign-in page (/claim/<CODE> or /in-app/claim/<CODE>);
#   - the app printed "publik embed: opened", then "publik embed: done" no more than 5 s after
#     the fake publik said "claimed" (and never before it);
#   - the app printed "publik sign-in test: passed" (the gate let the person in);
#   - the app printed no "publik sheet:" line (the old SFSafariViewController sheet).
# Needs UDID (a booted iPhone simulator) and APP (the built test-hooks App.app).
set -euo pipefail

: "${UDID:?UDID of a booted simulator}"
: "${APP:?path of the built App.app}"
OUT="${RUNNER_TEMP:-/tmp}"
FAKE_LOG="$OUT/fake-publik.log"
APP_LOG="$OUT/embed-test.log"
BUNDLE=app.lunara.mobile
mask() { sed -E 's/(pk|pat|pbt)_[A-Za-z0-9_-]{4,}/\1_[masked]/g; s/(Bearer )[^ "]+/\1[masked]/g'; }

SIGN_IN_AFTER_MS=3000 node "$(dirname "$0")/fake-publik.mjs" > "$FAKE_LOG" 2>&1 &
FAKE=$!
trap 'kill "$FAKE" 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do
  if curl -s -o /dev/null http://localhost:8787/health; then break; fi
  sleep 0.25
done

# A clean start: no app data and no key from the self-test run (the Keychain outlives the app).
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
xcrun simctl uninstall "$UDID" "$BUNDLE" 2>/dev/null || true
xcrun simctl keychain "$UDID" reset 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"

: > "$APP_LOG"
echo "Launch: $(date -u +%T)"
SIMCTL_CHILD_PUBLIK_API_BASE_URL=http://localhost:8787/api/v1 \
SIMCTL_CHILD_PUBLIK_TEST_SIGN_IN=1 \
SIMCTL_CHILD_DO_NOT_TRACK=1 \
  xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE" > "$APP_LOG" 2>&1 &
LAUNCH=$!

for _ in $(seq 1 180); do
  if grep -a -q 'publik sign-in test:' "$APP_LOG"; then break; fi
  sleep 0.5
done
sleep 1
kill "$LAUNCH" 2>/dev/null || true
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
tr -d '\r' < "$APP_LOG" > "$APP_LOG.txt"

stamp() { sed -n "s/.*$1.* at=\([0-9][0-9]*\).*/\1/p" "$2" | head -n 1; }
OPENED=$(stamp 'publik embed: opened' "$APP_LOG.txt")
DONE=$(stamp 'publik embed: done' "$APP_LOG.txt")
CLOSED_BY_HAND=$(grep -a -c 'publik embed: closed' "$APP_LOG.txt" || true)
CLAIMED=$(stamp 'fake-publik: claimed' "$FAKE_LOG")
PAGE_DEST=$(sed -n 's/.*embed page opened .* dest=\([a-z-]*\).*/\1/p' "$FAKE_LOG" | head -n 1)
BROWSER_PAGES=$(grep -a -c 'browser claim page opened' "$FAKE_LOG" || true)
SHEET_LINES=$(grep -a -c '^publik sheet:' "$APP_LOG.txt" || true)
PASSED=$(grep -a -m1 '^publik sign-in test: passed' "$APP_LOG.txt" || true)

echo "fake publik:"
mask < "$FAKE_LOG" | sed 's/^/  /'
echo "app lines:"
grep -a -E '^publik (embed|sheet|sign-in test)' "$APP_LOG.txt" | mask | sed 's/^/  /' || true

fail() {
  echo "::error::$1"
  echo "App output (last 60 lines):"
  tail -n 60 "$APP_LOG.txt" | mask
  exit 1
}
[ -n "$OPENED" ] || fail "The app did not open the sign-in frame."
[ -n "$PAGE_DEST" ] || fail "The fake publik never served the embedded sign-in page."
[ "$PAGE_DEST" != "document" ] || fail "The sign-in page loaded as a whole page (Sec-Fetch-Dest: document), not in the app's frame."
[ "$PAGE_DEST" = "iframe" ] || echo "::warning::The page request had Sec-Fetch-Dest '${PAGE_DEST}' (expected 'iframe')."
[ "${BROWSER_PAGES:-0}" = 0 ] || fail "The app asked for an old browser sign-in page."
[ "${SHEET_LINES:-0}" = 0 ] || fail "The app opened the old sign-in sheet."
[ -n "$CLAIMED" ] || fail "The fake publik never said claimed."
[ "${CLOSED_BY_HAND:-0}" = 0 ] || fail "The frame closed without a sign-in (Close, or a message from another source was trusted)."
[ -n "$DONE" ] || fail "The frame did not close by itself after the sign-in."
DELAY=$((DONE - CLAIMED))
OPEN_FOR=$((DONE - OPENED))
echo "The frame was open for ${OPEN_FOR} ms. It closed ${DELAY} ms after publik said claimed."
[ "$DELAY" -ge 0 ] || fail "The frame closed before publik said claimed (a message from another source was trusted)."
[ "$DELAY" -le 5000 ] || fail "The frame closed ${DELAY} ms after the claim (limit: 5000 ms)."
[ -n "$PASSED" ] || fail "The gate did not let the person in after the sign-in."
echo "$PASSED"
