#!/bin/bash
# ios.sh App.app out/ "iPhone 17" ... : the bug button on each phone, with a fresh simulator.
set -uo pipefail
root="$(cd "$(dirname "$0")" && pwd)"; app="$1"; out="$2"; shift 2; mkdir -p "$out"; bad=0
(cd "$root" && xcodegen generate >/dev/null)
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
runtime="$(xcrun simctl list runtimes -j | python3 -c 'import json,sys; print([r["identifier"] for r in json.load(sys.stdin)["runtimes"] if r["isAvailable"] and "iOS" in r["identifier"]][-1])')"
xcrun simctl list runtimes | grep iOS
for type in "$@"; do
  name="$(echo "$type" | tr -dc 'A-Za-z0-9')"; id="$(xcrun simctl create "bug $name" "$type" "$runtime")" || { bad=1; continue; }
  date +%T; xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b >/dev/null
  if [ ! -d "$root/dd" ]; then xcodebuild build-for-testing -project "$root/Bug.xcodeproj" -scheme BugTests -destination "id=$id" -derivedDataPath "$root/dd" >"$out/build-test.log" 2>&1 || { grep error: "$out/build-test.log"; exit 1; }; fi
  xcrun simctl io "$id" screenshot "$out/media.png" >/dev/null 2>&1; xcrun simctl addmedia "$id" "$out/media.png"; xcrun simctl install "$id" "$app"
  xcodebuild test-without-building -project "$root/Bug.xcodeproj" -scheme BugTests -destination "id=$id" -derivedDataPath "$root/dd" -resultBundlePath "$root/$name.xcresult" >"$out/$name.log" 2>&1 || bad=1
  date +%T; echo "== $type"; grep -hE "^BUG|error: -\[" "$out/$name.log" | cut -c1-3000
  mkdir -p "$out/$name"; xcrun xcresulttool export attachments --path "$root/$name.xcresult" --output-path "$out/$name" >/dev/null
  python3 - "$out/$name" <<'P'
import json,os,sys
d=sys.argv[1]
for t in json.load(open(d+'/manifest.json')):
    for a in t['attachments']:
        n=a['suggestedHumanReadableName'].split('_')[0]
        if n[:2].isdigit(): os.rename(f"{d}/{a['exportedFileName']}",f"{d}/{n}.png")
P
  (cd "$out/$name" && sips -Z 1200 *.png >/dev/null)
  xcrun simctl shutdown "$id"
done
cp ~/Library/Logs/DiagnosticReports/App-*.ips "$out/" 2>/dev/null && { echo CRASHED; bad=1; }
exit $bad
