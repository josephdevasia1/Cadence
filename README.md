# Cadence

A study scheduler that runs on your Mac. It pulls your work and student Microsoft
calendars in, lets you plan study blocks around them, reminds you when they start,
and makes you write down what you learned before you can tick one off. Miss a
session and it asks what happened when you come back, then finds you a real gap in
the week to make it up.

Everything lives in a local SQLite file on your machine. Nothing is uploaded anywhere.

---

## Getting started

Cadence is already installed and running in the background — just open:

**http://localhost:48080**

It starts itself when you log in (see [Keeping reminders running](#keeping-reminders-running)),
so there's normally nothing to launch.

If you ever need to start it by hand:

```bash
npm install && npm run serve
```

While changing code, use `npm run dev` instead — that runs the API on 48080 and the
Vite dev server on 5173 with hot reload.

> Port 48080 is deliberately off the beaten track: clear of the usual dev ports
> (3000/5173/8080) and below macOS's ephemeral range (49152+), so nothing else should
> ever take it. Change it with `CADENCE_PORT` in `.env` if you like — update
> `API_TARGET` in `vite.config.js` and rerun `npm run autostart` if you do.

---

## Connecting your calendars

### The easy way — published ICS links (no setup)

Do this once per Microsoft account (work and student separately):

1. Open Outlook on the web, signed in to that account.
2. **Settings → Calendar → Shared calendars**.
3. Under **Publish a calendar**, pick the calendar, choose **Can view all details**,
   and hit **Publish**.
4. Copy the **ICS** link (not the HTML one).
5. In Cadence: **Settings → Add a calendar**, choose Work or Student, paste, connect.

Feeds refresh on launch and every 15 minutes, and recurring lectures/meetings are
expanded properly. This is read-only, which is usually what you want — your study
blocks stay in Cadence rather than cluttering your work calendar.

### If your organisation has publishing switched off

Some work and university tenants disable calendar publishing. In that case use
Microsoft sign-in, which needs a free app registration:

1. **portal.azure.com → App registrations → New registration**
2. Redirect URI (type **Web**): `http://localhost:48080/api/graph/callback`
3. Supported account types: **Accounts in any organizational directory and personal
   Microsoft accounts** — this is the setting that lets both your work and student
   accounts sign in to the same app.
4. Copy `.env.example` to `.env`, set `GRAPH_CLIENT_ID` to the Application (client) ID,
   restart.

The Microsoft sign-in buttons then appear in Settings, and each account connects
separately.

### Sending your study blocks *to* Apple Calendar

Cadence publishes its own feed at `http://localhost:48080/calendar.ics`. In the
Calendar app: **File → New Calendar Subscription**, paste that URL, set auto-refresh
to 5 minutes. Your study sessions then show up alongside everything else, with ✅ on
completed ones and 🔄 on make-ups.

---

## Putting it in your Dock

Cadence installs as a proper Mac app, no App Store involved:

1. Open `http://localhost:48080` in **Safari**.
2. **File → Add to Dock**.

It gets its own window with no browser chrome, its own icon, and shows up in
Mission Control and ⌘-Tab.

**The widget:** do the same with `http://localhost:48080/widget`. That's a compact
glanceable view — streak, level, today's sessions, what's next — designed to be
resized small and parked in a corner of the screen or on a second desktop.

---

## Using it on Windows too

There are two quite different things you might want here, and the easy one is
probably the one you want.

### Option A — no install, shared data (recommended)

The server already listens on your whole network, so **the Windows machine can
just use the Mac's copy**. On the Mac, the server prints its address at startup:

```
Cadence server  →  http://localhost:48080
On this network  →  http://192.168.4.47:48080
```

Open that second URL in Edge or Chrome on the Windows machine and you get the
full app — same sessions, same streak, same deadlines, because it is literally
the same database. Install it as a proper window with **⋯ → Apps → Install this
site as an app**.

The trade-offs, honestly:

- The Mac has to be **awake and on the same network**.
- **Reminders fire on the Mac**, since that is where the server runs. The Windows
  browser shows in-app toasts while the tab is open, but not system
  notifications — browsers only allow those over HTTPS or localhost.

> **Worth knowing:** listening on the whole network means anyone else on that
> Wi-Fi can open your planner. That is fine at home, less fine on campus or in a
> hotel. To lock it to the Mac only, put `CADENCE_HOST=127.0.0.1` in `.env` and
> restart — Option B then becomes your route.

### Option B — install the packaged app (a real .exe)

There is a proper Windows installer. No Node, no npm, no terminal.

Build it on the Mac:

```bash
npm run dist:win
```

That produces two files in `release/`:

| File | What it is |
| --- | --- |
| `Cadence-Setup-1.0.0.exe` | Installer — Start Menu entry, desktop shortcut, uninstaller |
| `Cadence-Portable-1.0.0.exe` | Single file, runs with no install (good for a USB stick) |

Copy either onto the Windows machine and run it. Roughly 97 MB, because it
bundles its own Node and Chromium so nothing needs installing.

The packaged app is a real desktop program: its own window, a tray icon, and it
starts at login by default so reminders keep working. Closing the window hides
it to the tray rather than quitting — quitting would stop reminders, so that
option is spelled out in the tray menu.

> **Windows will warn you the first time.** The app is unsigned — a code-signing
> certificate costs a few hundred a year and is not worth it for a personal
> tool. You will get a blue "Windows protected your PC" box: click **More info**,
> then **Run anyway**. That happens once per installer.

Its data lives in `%APPDATA%\Cadence\data\cadence.db`, not in the program
folder, so upgrades and uninstalls do not touch your history.

### Option C — run it from source on Windows

Only worth it if you want to change the code.

1. Install [Node.js](https://nodejs.org) (LTS).
2. Copy the project folder over, or `git clone` it. Do **not** copy
   `node_modules/` — it contains platform-specific binaries.
3. In the folder:

   ```
   npm install
   npm run serve
   ```

4. Open **http://localhost:48080**, and install it as an app from Edge or Chrome
   via **⋯ → Apps → Install this site as an app**.

To keep it running in the background so reminders work:

```
npm run autostart:win
```

That drops a launcher in your Startup folder — no administrator rights needed —
and starts it immediately. Undo with `npm run autostart:win -- -Uninstall`.

> **A note if you ever run the packaged app on the Mac too:** it stores its
> database under the app's own data folder, not the project's `data/`, and it
> binds the same port. So it would be a *second, separate* Cadence rather than
> the one your launchd agent runs. On the Mac, stick with the existing setup.

### What differs on Windows

| | macOS | Windows |
| --- | --- | --- |
| Reminders | ✅ native notifications | ✅ native toasts |
| Runs at login | `npm run autostart` | `npm run autostart:win` |
| Install as an app | Safari → Add to Dock | Edge/Chrome → Install as app |
| Desktop widget | ✅ WidgetKit | ❌ macOS only — use the `/widget` page in its own window |
| Calendar subscription | Apple Calendar | Outlook → Add calendar → Subscribe from web |

Everything else — quick add, breaks, deadlines, find-time, streaks, ICS sync —
is plain Node and behaves identically.

### Keeping two installs in sync

If you go with Option B, the two copies are independent. Your data is the single
file `data/cadence.db`, so copying that file across moves everything with it.

**Do not put `data/` in OneDrive or Dropbox to sync it live.** SQLite and
file-sync services corrupt each other when both ends write, and the failure mode
is a database you cannot open. If you want one shared history, use Option A.

---

## The native widget

There's a real WidgetKit widget in [`macos-widget/`](macos-widget/) — the kind that
sits on your desktop wallpaper or in Notification Center next to Weather and
Calendar, in Small, Medium and Large.

Building it needs Xcode (free, ~7GB) because Command Line Tools can't sign an app
extension. The Swift is written and type-checks cleanly against the macOS SDK;
Xcode only packages it. Full build steps are in
[`macos-widget/README.md`](macos-widget/README.md) — roughly five minutes of
clicking, or one command if you have XcodeGen.

| Size | Shows |
| --- | --- |
| Small | Streak, done/total today, next session, level bar |
| Medium | Streak and level, plus your next four sessions |
| Large | The whole day, level progress, and what's next on your synced calendars |

It refreshes every 15 minutes, and more precisely around session start/end times.

---

## Keeping reminders running

Reminders are fired by the server, not the browser, so they reach you even when the
window is closed or behind something else. That means the server needs to be running.

**This is already set up.** A launchd agent (`~/Library/LaunchAgents/com.cadence.scheduler.plist`)
starts Cadence automatically and keeps it alive — if the process ever crashes or is
killed, launchd restarts it within seconds. You never need to run `npm run serve`
again; just open `http://localhost:48080`.

It starts **when you log in**, not at the moment the Mac powers on. That's deliberate,
not a limitation: macOS notifications have to be posted into a logged-in user's
session, so an agent that ran before login couldn't actually deliver a reminder. From
your point of view it amounts to the same thing — by the time you're at the desktop,
it's already running.

Two agents are installed: `com.cadence.scheduler` (the server) and
`com.cadence.widgethost` (the hidden app that forwards widget clicks and keeps
the widget live).

> Logs live in `~/Library/Logs/Cadence/`, not in the project. macOS blocks a
> launchd agent from writing inside `~/Desktop`, and a job whose log path it
> can't open dies with `EX_CONFIG` before it ever runs.

Useful commands:

```bash
launchctl list | grep cadence          # check both agents (PID, exit code)
tail -f ~/Library/Logs/Cadence/cadence.log     # watch the server log
npm run autostart                      # reinstall, e.g. after moving the folder
bash scripts/install-autostart.sh --uninstall   # stop it starting automatically
```

If you move or rename the project folder, run `npm run autostart` again — the agent
stores an absolute path.

The first reminder will ask for notification permission. If you never see them, check
**System Settings → Notifications → Script Editor** is allowed, and use the **Send
test** button in Settings.

---

## How it works day to day

**Quick add.** There's a box sitting above the week grid at all times — click it
and type. No shortcut needed. (Pressing **A** or **/** opens the same thing as a
centred palette, if you prefer keys.)

Type the whole session on one line:

```
Compiler revision tomorrow 3pm 90m
Read chapter 4 today 7-8:30pm
#Practice Mock exam next monday 9am
Problem set friday 10am 2h
```

It understands `today` / `tonight` / `tomorrow`, weekday names (and `next friday`),
`in 3 days`, dates like `aug 20`, 12- and 24-hour times, ranges like `7-8:30pm`,
durations like `90m` / `1h30` / `2 hours`, and `#Subject` tags. A live preview
shows exactly what it parsed before you commit — press **↵** to add it, or **Tab**
to open the full form with everything already filled in.

**Breaks and priority** are picked up from the same line:

```
8pm to 10pm thesis paper review mandatory with 10 minute break in between
Deep work 9am-12pm with 10 min break every 45 minutes
Revision tomorrow 2pm 3h pomodoro
Essay draft friday 10am 2h with two 5 minute breaks
Optional reading tonight 1h with a break
```

| You write | It means |
| --- | --- |
| `with a 10 minute break` | one break, halfway through |
| `10 min break every 45 minutes` | repeating breaks at that interval |
| `two 5 minute breaks` | that many, spaced evenly |
| `pomodoro` | 5-minute break every 25 minutes |
| `mandatory` / `important` / `urgent` | high priority — heavier spine on the block, `!` next to the title |
| `optional` / `nice to have` | low priority |

Breaks sit **inside** the block: an 8–10pm session with a 10-minute break still
ends at 10pm, it just contains 110 minutes of work and one pause.

If no time is given it uses the next quarter-hour; if the time you named has
already passed today, it assumes you meant tomorrow.

> **Why `A` and not just `⌘K`?** Whatever is hosting the page gets first refusal
> on modifier combos — Chrome takes ⌘K for its address bar, and the Claude
> desktop app takes it for its own chat. A plain letter can never be stolen, so
> `A` and `/` always work. ⌘K and ⌘J still work in the standalone Dock app,
> where there is no browser chrome to intercept them.

**Keyboard shortcuts.** Press **?** for the full list.

| Key | Does |
| --- | --- |
| `A` or `/` | Quick add — plain keys, nothing can intercept them |
| `⌘K` / `⌘J` | Quick add, when the browser lets it through |
| `N` | New session (full form) |
| `T` | Jump to this week |
| `[` / `]` | Previous / next week |
| `1` `2` `3` `4` | Week · Journal · Insights · Settings |
| `R` | Sync calendars now |
| `?` | Shortcut list |

**Planning.** Click and drag on any day in the week grid to block out time. The
"Repeat across this week" chips create the same block on several days at once, so
setting up a whole week takes one form. Your synced calendar events show up muted
in the background so you're always planning around real commitments.

**Copying a week forward.** Lay out one week the way it really runs — shifts,
lectures, standing commitments — then use the copy button in the toolbar to
replicate it. Tick only the things that actually repeat (your shifts, not a
one-off meeting), choose how far ahead (next week up to 16 weeks), and it
creates them all on the same weekday and time.

This is the fastest way to set up a semester of shifts, and it's the answer when
your rota lives somewhere that won't sync — Teams Shifts, for instance, doesn't
publish to Outlook and its Graph API needs admin consent.

Two things worth knowing:

- Times are shifted by **local date arithmetic**, not by adding 7×24 hours, so a
  7am shift stays at 7am across a daylight-saving change instead of drifting.
- Copying the same thing twice is harmless. Anything already scheduled at that
  exact time is skipped, and you're told how many were.

**Deadlines.** Add what's due and by when, optionally with the hours of work it
needs. Cadence then works backwards: a countdown, how much you've actually done
against the target, the pace now required per day, and a warning when the hours
left aren't yet in the diary. The progress bar shows two things — solid for
hours completed, faded for hours booked but not yet done.

**Find time.** Tell it "6 hours before Friday" and it proposes concrete blocks
in genuinely free gaps, then books the ones you approve. It:

- never double-books against a synced event or an existing session
- **spreads the work across days** rather than stacking it — the cost of a day
  rises once it already has a block on it, because six hours in two evenings is
  how a plan dies
- prefers times of day you actually follow through on (see below)
- explains each suggestion, e.g. *"Friday — free right after Meet Prof. Tao Hou"*

If it can't find room for everything it says so and by how much, rather than
quietly scheduling less.

Launch it from the toolbar, or straight from a deadline that's behind.

**It learns when you actually show up.** Completions are tracked by part of day
and weekday. Once there's enough evidence, every suggestion — make-ups included —
leans toward the times you keep and away from the ones you skip. Insights shows
the breakdown and the conclusion it drew. Parts of the day with fewer than four
sessions are ignored, so one bad evening can't skew your schedule.

**Streak freezes.** You earn one freeze per 7 days studied, holding at most 2.
If you miss a day while a freeze is banked, it's spent automatically overnight to
bridge the gap and your run survives — you get a notification saying so. Losing a
30-day streak to one bad day is exactly when people abandon a habit tracker; the
cap and the slow earn rate mean freezes can't paper over actually falling off.
A frozen day keeps the streak alive but never counts as study.

**Reminders.** Each session nudges you a configurable number of minutes before it
starts, through a native macOS notification.

**Running a session.** Press **▶** next to anything in today's list (or **Start
now** in the session form) and it goes live. A focus bar appears across the top
of the week with:

- a live countdown of time left, and elapsed time
- a countdown to your next break
- an **End session** button

While it runs you get native notifications at each boundary — *"☕️ Break time —
10 minutes. Back at 9:05 PM"*, then *"▶︎ Back to work"* when it's over, and
*"Time is up"* at the planned finish. Break times anchor to when you actually
pressed Start, so beginning ten minutes late shifts the breaks with you rather
than firing them early.

Pressing **End session** stops the clock and goes straight into the "what did you
learn" prompt. Only one session runs at a time; starting another releases the
previous one. If you forget to end one, it's handed back automatically three
hours past its planned finish so it can be picked up by the missed-session flow.

**Finishing.** Ticking a session off opens a prompt asking what you learned or did.
You can't close it out without writing something — that's deliberate, and those
entries build up into the Journal, which is searchable. You also rate how solid it
feels and log how many minutes you were actually focused.

**Rewards.** Finishing earns XP (scaled by length, with bonuses for make-ups and
substantial reflections), which drives a level, and there are 16 badges tied to
streaks, hours, sessions, reflections and comebacks. Each completion also draws a
small real-world treat card — take a walk, one episode, a coffee.

**Streaks.** A day counts once you complete at least one session in it. The streak
stays alive through today until the day actually ends, so it isn't broken the moment
you wake up. Insights shows a 17-week consistency heatmap.

**Missing things.** Anything still unstarted 30 minutes past its end time (adjustable)
becomes *missed*. Next time you open the app you get a "Welcome back" prompt for each
one: pick the closest reason, add a note, and record what you did with that time
instead. Then Cadence scans your synced calendars and existing plans for genuinely
free gaps in the next 7 days and offers three make-up slots, preferring the same time
of day. One click reschedules it, flagged as a make-up and worth bonus XP.

The reasons you give are aggregated in Insights under "Why sessions slip", which is
where the useful pattern usually shows up.

---

## A system-wide quick-add hotkey

⌘K only works while Cadence is focused. To capture a session from anywhere —
mid-lecture, in the middle of an email — wire the same endpoint to a global
shortcut using the built-in Shortcuts app. No extra software.

1. Open **Shortcuts** → **+** for a new shortcut.
2. Add **Ask for Input**. Set Input Type to **Text**, prompt to something like
   "What are you adding?"
3. Add **Get Contents of URL**:
   - URL: `http://localhost:48080/api/quick-add`
   - Expand **Show More** → Method: **POST**
   - Request Body: **JSON**
   - Add a field: key `text`, type Text, value = the **Provided Input** variable
     from step 2.
4. Name it *Add to Cadence*.
5. Open the shortcut's details (ⓘ) → **Add Keyboard Shortcut** → press something
   free, e.g. **⌃⌥Space**.

That hotkey now pops a text box from any app, and whatever you type is parsed by
the same engine as ⌘K and lands in your week. It works whether or not Cadence is
open, because the launchd agent is always running.

---

## Layout

```
server/
  index.js       REST API, SSE stream, ICS feed, static hosting
  db.js          SQLite schema and settings store
  calendar.js    ICS fetch/parse/expand, Microsoft Graph, outbound feed
  scheduler.js   30s tick: fires reminders, marks misses, syncs feeds
  makeup.js      free-slot finder for make-up suggestions
  progress.js    streaks, XP, levels, badges, heatmap
  quickparse.js  natural-language parser behind quick add and the global hotkey
  breaks.js      turns break settings into concrete break windows
  freetime.js    the one place that knows what counts as a free hour
  planner.js     "find me N hours before X" — proposes and spreads blocks
  goals.js       deadlines, progress and required-pace arithmetic
  history.js     when you actually follow through, by time of day
src/
  App.tsx        shell, routing, keyboard shortcuts, live updates
  api.ts         typed client
  styles.css     design system
  components/    week grid, command palette, modals, journal, insights, settings
macos-widget/    native WidgetKit widget (build once in Xcode)
scripts/
  reset.js               clear your data
  install-autostart.sh   run at login via launchd
```

## Useful commands

| Command | What it does |
| --- | --- |
| `npm run serve` | Build and run the real app on :48080 |
| `npm run dev` | Dev mode with hot reload on :5173 |
| `npm run reset` | Clear sessions, reflections and badges (keeps calendars) |
| `npm run reset -- --all` | Wipe everything including calendars and settings |
| `npm run autostart` | Start automatically at login |

## Notes

- Your data is a single SQLite file at `data/cadence.db`. Back it up by copying it.
- The app is single-user and binds to localhost only.
- Times are stored in UTC and displayed in your local timezone; recurring events from
  ICS feeds are expanded with the correct local wall-clock time.
