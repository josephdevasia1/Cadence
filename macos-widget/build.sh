#!/bin/bash
# Rebuild and reinstall the Cadence widget.
#   bash macos-widget/build.sh
#
# Use this rather than a bare `xcodebuild`. The project lives under ~/Desktop,
# which macOS treats as a protected location and stamps every file it writes
# there with a `com.apple.provenance` extended attribute. codesign refuses to
# sign a bundle carrying one ("resource fork, Finder information, or similar
# detritus not allowed"), and clearing it does not help because the next build
# puts it straight back. Building into a path outside that tree avoids it.
set -e

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="${TMPDIR:-/tmp}/cadence-widget-build"
APP_NAME="Cadence Widget"

cd "$PROJECT_DIR"

if ! command -v xcodebuild >/dev/null; then
  echo "Xcode is not set up. Install it, then run:"
  echo "  sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
  exit 1
fi

if [ ! -d Cadence.xcodeproj ]; then
  if command -v xcodegen >/dev/null; then
    echo "Generating Cadence.xcodeproj…"
    xcodegen generate
  else
    echo "No Cadence.xcodeproj and xcodegen is not installed."
    echo "  brew install xcodegen"
    exit 1
  fi
fi

echo "Building (output in $BUILD_DIR)…"
rm -rf "$BUILD_DIR"
xcodebuild -project Cadence.xcodeproj -scheme Cadence -configuration Release \
  -derivedDataPath "$BUILD_DIR" \
  CODE_SIGN_IDENTITY="-" \
  build > "$BUILD_DIR.log" 2>&1 || {
    echo "Build failed. Last 20 lines:"
    tail -20 "$BUILD_DIR.log"
    exit 1
  }

echo "Installing to /Applications/$APP_NAME.app…"
osascript -e "quit app \"$APP_NAME\"" 2>/dev/null || true
sleep 1
rm -rf "/Applications/$APP_NAME.app"
cp -R "$BUILD_DIR/Build/Products/Release/$APP_NAME.app" /Applications/
rm -rf "$BUILD_DIR" "$BUILD_DIR.log"

open -a "/Applications/$APP_NAME.app"
sleep 3

echo
echo "Done. Registered extension:"
pluginkit -m -v -p com.apple.widgetkit-extension 2>/dev/null | grep -i cadence || \
  echo "  (not listed yet — give it a moment, or open the app manually)"
echo
echo "Add it: right-click the desktop → Edit Widgets → search \"Cadence\"."
