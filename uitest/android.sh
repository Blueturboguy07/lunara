#!/bin/bash
# android.sh app.apk out/
mkdir -p "$2"; adb logcat -G 32M; adb logcat -c; node uitest/fake.mjs > "$2/fake.log" 2>&1 &
sleep 2; node uitest/android.mjs "$1" "$2" 2>&1 | tee "$2/result.log"; code=${PIPESTATUS[0]}
grep -a "^PAGE" "$2/fake.log" | cut -c1-500 | head -30; adb logcat -d | grep -aE "Capacitor|chromium|AndroidRuntime|ActivityTaskManager|ActivityManager|am_|wm_" | grep -aiE "lunara|launcher|Capacitor" | cut -c1-260 | head -6000 > "$2/logcat.log"; exit $code
