#!/usr/bin/env bash
# EP-033: checks on the Android emulator that a reminder fires offline with the app closed.
# Usage: scripts/ep033-reminder-fire.sh  (an emulator with the release build installed)
set -euo pipefail
ADB=~/Android/Sdk/platform-tools/adb
PKG=dev.expenseplanner.app
# Three minutes from now, in the emulator's own time zone.
TIME=$($ADB shell 'date -d @$(( $(date +%s) + 180 )) +%H:%M' | tr -d '\r')
echo "rule time: $TIME"
~/.maestro/bin/maestro test -e TIME="$TIME" apps/mobile/e2e/reminders-fire.yaml > /dev/null
# Closed, not force-stopped: a force stop would cancel the app's alarms.
$ADB shell am kill "$PKG"
$ADB shell cmd connectivity airplane-mode enable || true
echo "app process: $($ADB shell pidof $PKG || echo none)"
echo "airplane mode: $($ADB shell settings get global airplane_mode_on | tr -d '\r')"
until [ "$($ADB shell date +%H:%M | tr -d '\r')" \> "$TIME" ]; do sleep 10; done
sleep 30
$ADB shell dumpsys notification --noredact | grep -E "pkg=$PKG|android.title=|android.text=" | grep -A2 "pkg=$PKG" || { echo "NO NOTIFICATION"; exit 1; }
$ADB shell cmd connectivity airplane-mode disable || true
