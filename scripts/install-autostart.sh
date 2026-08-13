#!/bin/bash
# Keeps Cadence running in the background so reminders fire even when you
# have not opened the app. Run:  bash scripts/install-autostart.sh
# Remove later with:            bash scripts/install-autostart.sh --uninstall
set -e

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLIST="$HOME/Library/LaunchAgents/com.cadence.scheduler.plist"
NODE_BIN="$(command -v node)"

if [ "$1" = "--uninstall" ]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  WIDGET_PLIST="$HOME/Library/LaunchAgents/com.cadence.widgethost.plist"
  launchctl unload "$WIDGET_PLIST" 2>/dev/null || true
  rm -f "$WIDGET_PLIST"
  echo "Cadence will no longer start automatically."
  exit 0
fi

if [ ! -d "$PROJECT_DIR/dist" ]; then
  echo "Building the app first..."
  (cd "$PROJECT_DIR" && npm run build)
fi

# Logs go to the standard location, not into the project. If the project lives
# under ~/Desktop (or Documents/Downloads), macOS blocks a launchd agent from
# writing there and the job dies with EX_CONFIG before it ever runs.
LOG_DIR="$HOME/Library/Logs/Cadence"
mkdir -p "$HOME/Library/LaunchAgents" "$PROJECT_DIR/data" "$LOG_DIR"

cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.cadence.scheduler</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$PROJECT_DIR/server/index.js</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$PROJECT_DIR</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$LOG_DIR/cadence.log</string>
  <key>StandardErrorPath</key>
  <string>$LOG_DIR/cadence.error.log</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key>
    <string>production</string>
    <key>CADENCE_PORT</key>
    <string>48080</string>
    <!-- launchd starts with a minimal PATH; osascript (notifications) lives in /usr/bin. -->
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <!-- Wait for the network before the first calendar sync on a cold boot. -->
  <key>ProcessType</key>
  <string>Background</string>
</dict>
</plist>
PLISTEOF

launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"

echo "Done. Cadence now runs at login on http://localhost:48080"
echo "Logs: $LOG_DIR/cadence.log"

# ---------------------------------------------------------------------------
# The widget host app, if it has been built. It is a hidden menu-bar accessory
# that forwards widget clicks to the app and keeps the widget's data live, so
# it needs to be running for either of those to work.
# ---------------------------------------------------------------------------
WIDGET_APP="/Applications/Cadence Widget.app"
WIDGET_PLIST="$HOME/Library/LaunchAgents/com.cadence.widgethost.plist"

if [ -d "$WIDGET_APP" ]; then
  cat > "$WIDGET_PLIST" <<WPLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.cadence.widgethost</string>
  <key>ProgramArguments</key>
  <array>
    <string>$WIDGET_APP/Contents/MacOS/Cadence Widget</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
</dict>
</plist>
WPLIST

  launchctl unload "$WIDGET_PLIST" 2>/dev/null || true
  launchctl load "$WIDGET_PLIST"
  echo "Widget host will also start at login (keeps the widget live)."
else
  echo "Widget app not built yet — run 'bash macos-widget/build.sh' first if you want it."
fi
