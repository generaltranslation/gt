#!/usr/bin/env bash
# Builds the platform check for each Apple target. Runs it on Intel, Mac Catalyst and the iOS simulator.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

blood build platforms.main --target macos-x64 --release -o "$out/macos-x64"
arch -x86_64 "$out/macos-x64"

build() { # target, SDK, Clang triple
  blood build platforms --target "$1" --emit staticlib --release -o "$out/$1.a"
  local sysroot
  sysroot=$(xcrun --sdk "$2" --show-sdk-path)
  local extra=()
  if [[ $1 == maccatalyst-* ]]; then
    extra=(-iframework "$sysroot/System/iOSSupport/System/Library/Frameworks" -L"$sysroot/System/iOSSupport/usr/lib")
  fi
  xcrun --sdk "$2" clang -target "$3" -isysroot "$sysroot" ${extra[@]+"${extra[@]}"} \
    examples/platforms/host.c "$out/$1.a" -licucore -o "$out/$1"
  echo "$1 links ✓"
}

build ios-arm64 iphoneos arm64-apple-ios17.4
build ios-sim-arm64 iphonesimulator arm64-apple-ios17.4-simulator
build maccatalyst-arm64 macosx arm64-apple-ios17.4-macabi
build tvos-arm64 appletvos arm64-apple-tvos17.4
build tvos-sim-arm64 appletvsimulator arm64-apple-tvos17.4-simulator
build visionos-arm64 xros arm64-apple-xros1.1
build visionos-sim-arm64 xrsimulator arm64-apple-xros1.1-simulator
build watchos-arm64 watchos arm64-apple-watchos26.0
build watchos-sim-arm64 watchsimulator arm64-apple-watchos10.4-simulator

"$out/maccatalyst-arm64"

device=$(xcrun simctl list devices available --json |
  jq -r '[.devices | to_entries[] | select(.key | contains("SimRuntime.iOS")) | .value[]][0].udid')
xcrun simctl bootstatus "$device" -b
xcrun simctl spawn "$device" "$out/ios-sim-arm64"
