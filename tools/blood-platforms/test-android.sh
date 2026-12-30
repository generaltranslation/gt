#!/usr/bin/env bash
# Runs the platform check on the connected device or emulator: test-android.sh <check.apk>
set -euo pipefail
adb install -r "$1"
adb logcat -c
adb shell am start -W -n dev.gt.check/.Main
for _ in $(seq 60); do
  log=$(adb logcat -d -v raw -s gt-check:I AndroidRuntime:E)
  if grep -qE '^done$|FATAL EXCEPTION' <<< "$log"; then break; fi
  sleep 1
done
echo "$log"
grep -qx 'main: ok' <<< "$log"
grep -qx 'worker: ok' <<< "$log"
