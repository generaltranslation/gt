#!/bin/bash

set -euo pipefail

# Check if architecture argument is provided
if [ $# -eq 0 ]; then
    echo "Usage: $0 <architecture>"
    echo "Available architectures: darwin-x64, darwin-arm64, linux-x64, linux-arm64, windows-x64, all"
    exit 1
fi

ARCH=$1

# A Turbo cache hit restores dist/, but Bun compiles src/ directly.
node scripts/generate-version.js

# Create binaries directory
mkdir -p binaries

# --compile-autoload-package-json: a standalone executable does not read
# package.json files at run time by default, so a package loaded from the
# user's project (@generaltranslation/paraglide-js) would not resolve, nor
# would its dependencies.

build_darwin_x64() {
    echo "Building Darwin x64..."
    bun build src/bin/bin-entry.ts --compile --compile-autoload-package-json --target=bun-darwin-x64 --outfile=binaries/gt-darwin-x64 --external ""
    chmod +x binaries/gt-darwin-x64
}

build_darwin_arm64() {
    echo "Building Darwin ARM64..."
    bun build src/bin/bin-entry.ts --compile --compile-autoload-package-json --target=bun-darwin-arm64 --outfile=binaries/gt-darwin-arm64 --external ""
    chmod +x binaries/gt-darwin-arm64
}

build_linux_x64() {
    echo "Building Linux x64..."
    bun build src/bin/bin-entry.ts --compile --compile-autoload-package-json --target=bun-linux-x64 --outfile=binaries/gt-linux-x64 --external ""
    chmod +x binaries/gt-linux-x64
}

build_linux_arm64() {
    echo "Building Linux ARM64..."
    bun build src/bin/bin-entry.ts --compile --compile-autoload-package-json --target=bun-linux-arm64 --outfile=binaries/gt-linux-arm64 --external ""
    chmod +x binaries/gt-linux-arm64
}

build_windows_x64() {
    echo "Building Windows x64..."
    bun build src/bin/bin-entry.ts --compile --compile-autoload-package-json --target=bun-windows-x64 --outfile=binaries/gt-win32-x64.exe --external ""
    chmod +x binaries/gt-win32-x64.exe
}

case $ARCH in
    darwin-x64)
        build_darwin_x64
        ;;
    darwin-arm64)
        build_darwin_arm64
        ;;
    linux-x64)
        build_linux_x64
        ;;
    linux-arm64)
        build_linux_arm64
        ;;
    windows-x64)
        build_windows_x64
        ;;
    all)
        build_darwin_x64
        build_darwin_arm64
        build_linux_x64
        build_linux_arm64
        build_windows_x64
        ;;
    *)
        echo "Unknown architecture: $ARCH"
        echo "Available architectures: darwin-x64, darwin-arm64, linux-x64, linux-arm64, windows-x64, all"
        exit 1
        ;;
esac

echo "Build complete!"
