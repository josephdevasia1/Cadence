# Cadence — native macOS widget

> **Already built and installed.** It lives at `/Applications/Cadence Widget.app`
> and its extension is registered with macOS. To place it: right-click the
> desktop → **Edit Widgets** → search **Cadence**.
>
> To rebuild after changing anything: `bash macos-widget/build.sh`
>
> The host app is called *Cadence Widget* rather than *Cadence* so it doesn't
> collide with the Safari "Add to Dock" web app of the same name.

A real WidgetKit widget. Once built, it lives on your desktop or in Notification
Center alongside Weather and Calendar, in Small, Medium and Large sizes.

It reads `GET /api/widget` from the Cadence server on `localhost:48080`, so the
server needs to be running — which it already is, via the launchd agent.

**You need Xcode.** Command Line Tools alone can't build or code-sign an app
extension. Everything here type-checks cleanly against the macOS SDK already;
Xcode is only needed to package and sign it.

---

## Installing Xcode first

1. Open the **App Store**, search **Xcode**, click **Get** / **Install**.
   It's free but large — budget ~40GB of free space and a long download.
2. When it finishes, **open Xcode once**. It asks you to accept the licence and
   installs additional components. Let it finish before going further.
3. Point the command-line tools at the full Xcode instead of the standalone CLT.
   This needs your password, so run it yourself:

   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```

4. Check it took:

   ```bash
   xcodebuild -version
   ```

   You should see a version number rather than an error about a missing
   toolchain. If it complains, run `sudo xcodebuild -license accept`.

Nothing else in Cadence depends on Xcode — the server and web app keep working
exactly as before whether you install it or not.

---

## Route A — manual, no extra tools (recommended)

Xcode's template does the fiddly wiring for you. About five minutes.

**1. New project**
Xcode → **File → New → Project** → macOS → **App** → Next.
- Product Name: `Cadence`
- Interface: **SwiftUI**, Language: **Swift**
- Save it anywhere (e.g. inside this `macos-widget/` folder).

**2. Add the widget target**
**File → New → Target** → macOS → **Widget Extension** → Next.
- Product Name: `CadenceWidget`
- **Uncheck** "Include Live Activity" and "Include Configuration App Intent"
- Click **Activate** when it offers to activate the new scheme.

**3. Drop in the source files**
Delete the placeholder `CadenceWidget.swift` Xcode generated, then drag these in
from `Sources/`, ticking **Copy items if needed**:

| File | Add to target(s) |
| --- | --- |
| `Shared/CadenceModel.swift` | **both** Cadence and CadenceWidget |
| `Widget/CadenceWidget.swift` | CadenceWidget only |
| `Widget/CadenceWidgetViews.swift` | CadenceWidget only |
| `App/CadenceApp.swift` | Cadence only (replace the generated `CadenceApp.swift`) |

Ticking both targets for `CadenceModel.swift` matters — the app and the widget
each need their own copy of the model and API client.

**4. Allow network access** — for **each** of the two targets:

- **Signing & Capabilities** tab → **+ Capability** → **App Sandbox**, then tick
  **Outgoing Connections (Client)**.
- **Info** tab → add key `App Transport Security Settings` → inside it add
  `Allow Local Networking` = **YES**.

Skip this and the widget will sit on the offline state forever, because a
sandboxed extension can't open a socket and macOS blocks plain HTTP by default.

**5. Build and run**
Select the **Cadence** scheme → **⌘R**. The host window should say
*"Server is running"* with your streak. If it says signing failed, pick
**Signing & Capabilities → Team → your Apple ID** (a free personal team is fine).

**6. Place the widget**
Right-click the desktop wallpaper → **Edit Widgets** → search **Cadence** → drag
out whichever size you want. Notification Center works too.

---

## Route B — one command (what was used here)

```bash
bash macos-widget/build.sh
```

Generates the project if needed, builds, signs, installs to `/Applications` and
launches it. `project.yml` already sets the entitlements, Info.plists,
deployment target and the embed step.

### Why not just `xcodebuild`?

The project sits under `~/Desktop`, which macOS treats as a protected location
and stamps with a `com.apple.provenance` extended attribute on every file
written there. `codesign` then refuses the bundle with:

```
resource fork, Finder information, or similar detritus not allowed
```

Running `xattr -cr` doesn't fix it — the next build re-applies the attribute.
`build.sh` sidesteps it by building into a temp directory outside that tree.
Worth knowing if you ever build by hand.

---

## What each size shows

| Size | Content |
| --- | --- |
| **Small** | Streak, done/total today, next session, level bar |
| **Medium** | Streak + level on the left, next four sessions on the right |
| **Large** | Full day list (up to 7), level progress, and either sessions awaiting review or your next calendar event |

Completed sessions are struck through with a ✓, missed ones get `!`, make-ups get `↻`.
Clicking any of them opens Cadence in your browser.

## Clicking the widget

Goes straight to your calendar — no intermediate window.

macOS never opens a widget's URL itself; it always hands it to the containing
app. So *Cadence Widget.app* is a hidden menu-bar accessory (`LSUIElement`) with
no window at all. It catches the click and immediately opens the real Cadence
app, so all you see is your calendar.

It's also why the app must be running: a launchd agent
(`~/Library/LaunchAgents/com.cadence.widgethost.plist`) starts it at login. The
menu-bar **◈** gives you *Open Cadence*, *Refresh widget now*, and *Quit*.

## Live updates

The same background app holds the server's event stream open and reloads the
widget's timeline the moment anything changes — you complete a session, a break
starts, a calendar syncs. Reloads are coalesced (1.5s) because WidgetKit
rate-limits them.

That's on top of the scheduled refresh below, which is the fallback for when the
app isn't running.

## Refresh behaviour

macOS budgets how often widgets may reload, so this is deliberate rather than a
fixed timer:

- Normally every **15 minutes**.
- When a session is due to start or end within the next 15 minutes, it refreshes
  **just after that moment** instead, so the widget is right at the boundaries
  that matter.
- If the server is unreachable it retries every **5 minutes**.

The host app's **Refresh widget** button forces a reload immediately, which is
handy while you're setting things up.

## If the widget shows "Cadence isn't running"

1. Check the server: `curl -s localhost:48080/api/widget | head -c 80`
2. If that fails: `launchctl list | grep cadence`, and `npm run autostart` to reinstall.
3. If the server is fine but the widget still says offline, the network
   entitlement is missing — revisit step 4 for **both** targets.

## Changing the port

If you change `CADENCE_PORT`, update `origin` at the top of
`Sources/Shared/CadenceModel.swift` and rebuild.
