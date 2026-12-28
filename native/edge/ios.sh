#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
src="$SRCROOT/../native/edge"
node "$src/prepare.mjs"
build="$PROJECT_TEMP_DIR/edge-$PLATFORM_NAME"
cmake -S "$src" -B "$build" -G Xcode -DCMAKE_SYSTEM_NAME=iOS \
  -DCMAKE_OSX_SYSROOT="$SDKROOT" -DCMAKE_OSX_ARCHITECTURES="${ARCHS// /;}" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="$IPHONEOS_DEPLOYMENT_TARGET" \
  -DCMAKE_XCODE_ATTRIBUTE_CODE_SIGNING_ALLOWED=NO -DGGML_METAL=ON
cmake --build "$build" --target kova_edge --config Release --parallel 3
archives=()
while IFS= read -r -d '' path; do archives+=("$path"); done < <(find "$build" -type f \( -name 'libkova_edge.a' -o -name 'libllama.a' -o -name 'libggml*.a' \) -print0)
xcrun libtool -static -o "$BUILT_PRODUCTS_DIR/libKovaEdge.a" "${archives[@]}"
dest="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH"
mkdir -p "$dest"
cp "$src/bundle/qwen.gguf" "$src/bundle/"*.txt "$dest/"
