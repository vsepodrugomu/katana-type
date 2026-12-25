#!/bin/bash
set -euo pipefail

arch=$(node -p 'process.arch')
case "$arch" in
  arm64) folder=mac-arm64; cpu=arm64 ;;
  x64) folder=mac; cpu=x86_64 ;;
  *) exit 1 ;;
esac
export CSC_IDENTITY_AUTO_DISCOVERY=false
node node_modules/electron-builder/cli.js --mac dir "--$arch" --publish never
app="dist/$folder/Katana Type.app"
exe="Contents/MacOS/Katana Type"
voice=Contents/Resources/voice/whisper-cli
for file in "$app/$exe" "$app/$voice"; do
  test -x "$file"
  test "$(lipo -archs "$file")" = "$cpu"
done
test -f "$app/Contents/Resources/voice/ggml-small-q5_1.bin"
# Ad-hoc signing covers the nested command-line tool as well as Electron.
codesign --force --sign - --timestamp=none "$app/$voice"
codesign --force --deep --sign - --timestamp=none "$app"
codesign --verify --deep --strict --verbose=2 "$app"

stage=$(mktemp -d)
image="dist/KatanaType-mac-$arch.dmg"
ditto "$app" "$stage/Katana Type.app"
ln -s /Applications "$stage/Applications"
hdiutil create -ov -format UDZO -volname "Katana Type" -srcfolder "$stage" "$image"
hdiutil verify "$image"
mountdir=$(mktemp -d)
hdiutil attach "$image" -readonly -nobrowse -mountpoint "$mountdir"
trap 'hdiutil detach "$mountdir"' EXIT
codesign --verify --deep --strict "$mountdir/Katana Type.app"
node scripts/self-test.cjs "$mountdir/Katana Type.app/$exe"
shasum -a 256 "$image"
