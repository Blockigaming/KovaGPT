#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
src="$SRCROOT/../native/edge"
node "$src/prepare.mjs"
build="$PROJECT_TEMP_DIR/edge-$PLATFORM_NAME"
# The nested CMake project builds static libraries, even in an app Debug build.
# Keep Xcode preview settings out of compiler detection and use the active SDK.
unset ENABLE_DEBUG_DYLIB ENABLE_XOJIT_PREVIEWS
cc="$(xcrun --sdk "$PLATFORM_NAME" --find clang)"
cxx="$(xcrun --sdk "$PLATFORM_NAME" --find clang++)"
cmake -S "$src" -B "$build" -G Xcode -DCMAKE_SYSTEM_NAME=iOS \
  -DCMAKE_TRY_COMPILE_CONFIGURATION=Release -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
  -DCMAKE_XCODE_ATTRIBUTE_ENABLE_DEBUG_DYLIB=NO \
  -DCMAKE_C_COMPILER="$cc" -DCMAKE_CXX_COMPILER="$cxx" \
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
