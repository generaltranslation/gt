#!/usr/bin/env bash
# Packages the platform check as an APK: build-android.sh <output.apk>
set -euo pipefail
apk=$(realpath "$(dirname "$1")")/$(basename "$1")
cd "$(dirname "$0")/.."
source=examples/platforms/android
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
tools=$(printf '%s\n' "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$ANDROID_HOME/platforms/android-34/android.jar

mkdir -p "$out/apk/lib/arm64-v8a" "$out/classes"
blood build platforms.android --target android-arm64 --emit cdylib --release -o "$out/apk/lib/arm64-v8a/libcheck.so"
javac -source 11 -target 11 -Xlint:-options -classpath "$platform" -d "$out/classes" "$source/java/dev/gt/check/Main.java"
find "$out/classes" -name '*.class' -exec "$tools/d8" --min-api 29 --lib "$platform" --output "$out/apk" {} +
"$tools/aapt2" link -I "$platform" --manifest "$source/AndroidManifest.xml" -o "$out/base.apk"
(cd "$out/apk" && zip -qr "$out/base.apk" classes.dex lib)
"$tools/zipalign" -p 4 "$out/base.apk" "$apk"
keytool -genkeypair -keystore "$out/debug.jks" -storepass android -keypass android \
  -alias check -dname CN=check -keyalg RSA -validity 2
"$tools/apksigner" sign --ks "$out/debug.jks" --ks-pass pass:android "$apk"
