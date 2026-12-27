#!/bin/bash
# android.sh app.apk out/
mkdir -p "$2"; adb logcat -c; node uitest/fake.mjs > "$2/fake.log" 2>&1 &
sleep 2; node uitest/android.mjs "$1" "$2" 2>&1 | tee "$2/result.log"; code=${PIPESTATUS[0]}
grep -a "^PAGE" "$2/fake.log" | cut -c1-500 | head -30; adb logcat -d | grep -aE "Capacitor|chromium|AndroidRuntime" | tail -400 > "$2/logcat.log"; exit $code
