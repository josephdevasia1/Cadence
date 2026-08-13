import AppKit
import OSLog
import WidgetKit

/// `log show --predicate 'subsystem == "local.cadence.host"' --last 5m`
let log = Logger(subsystem: "local.cadence.host", category: "app")

/**
 * The widget extension has to ship inside an app, but that app should never get
 * in your way. It runs as a menu-bar accessory — no Dock icon, no window — and
 * does exactly two jobs:
 *
 *  1. Clicking the widget lands here, because macOS always routes `widgetURL`
 *     to the containing app rather than opening it itself. We forward straight
 *     on to the real Cadence app so you land on your calendar with nothing in
 *     between.
 *  2. It holds the server's event stream open and reloads the widget timeline
 *     the moment anything changes, so the widget is live rather than waiting
 *     for its next scheduled refresh.
 *
 * Deliberately plain AppKit rather than the SwiftUI App lifecycle: an app whose
 * only scene is a MenuBarExtra does not reliably receive the Apple Event that
 * carries a widget click.
 */
@main
enum CadenceHostMain {
    static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        // Accessory: menu bar only, never the Dock or the app switcher.
        app.setActivationPolicy(.accessory)
        app.run()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    /// 'GURL' — event class and id share the same four-char code. Spelled out
    /// so we don't pull in Carbon for two constants.
    private static let getURLEvent: UInt32 = 0x4755_524C

    private var statusItem: NSStatusItem?
    private let watcher = EventWatcher()

    func applicationWillFinishLaunching(_ notification: Notification) {
        // Must be registered before the app finishes launching, or the very
        // first click's event is dropped.
        NSAppleEventManager.shared().setEventHandler(
            self,
            andSelector: #selector(handleGetURL(_:withReply:)),
            forEventClass: AEEventClass(Self.getURLEvent),
            andEventID: AEEventID(Self.getURLEvent)
        )
        log.notice("registered GURL handler")
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        setUpStatusItem()
        watcher.start()
        WidgetCenter.shared.reloadAllTimelines()
        log.notice("launched")
    }

    @objc private func handleGetURL(
        _ event: NSAppleEventDescriptor,
        withReply reply: NSAppleEventDescriptor
    ) {
        let url = event.paramDescriptor(forKeyword: keyDirectObject)?.stringValue ?? "?"
        log.notice("widget click: \(url, privacy: .public)")
        openCadence()
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        log.notice("application(open:) with \(urls.count) url(s)")
        openCadence()
    }

    // MARK: Menu bar

    private func setUpStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "◈"
        item.menu = buildMenu()
        statusItem = item
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()
        menu.addItem(
            withTitle: "Open Cadence",
            action: #selector(openCadenceFromMenu),
            keyEquivalent: ""
        ).target = self
        menu.addItem(
            withTitle: "Refresh widget now",
            action: #selector(refreshWidget),
            keyEquivalent: ""
        ).target = self
        menu.addItem(.separator())
        menu.addItem(
            withTitle: "Quit Cadence Widget",
            action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q"
        )
        return menu
    }

    @objc private func openCadenceFromMenu() { openCadence() }

    @objc private func refreshWidget() {
        WidgetCenter.shared.reloadAllTimelines()
        log.notice("manual widget reload")
    }

    // MARK: Hand-off

    /// The sandbox redirects `homeDirectoryForCurrentUser` into our container,
    /// so ask the password database for the account's real home instead.
    private var realHome: URL {
        if let entry = getpwuid(getuid()), let dir = entry.pointee.pw_dir {
            return URL(fileURLWithPath: String(cString: dir))
        }
        return FileManager.default.homeDirectoryForCurrentUser
    }

    /// Open the Cadence app itself (no browser chrome), falling back to the URL.
    ///
    /// We deliberately do not check whether these exist first: a sandboxed app
    /// cannot stat paths outside its container, so `fileExists` always says no.
    /// Launching through LaunchServices *is* permitted, so just try each in turn.
    private func openCadence() {
        let candidates = [
            realHome.appendingPathComponent("Applications/Cadence.app"),
            URL(fileURLWithPath: "/Applications/Cadence.app"),
        ]
        attemptOpen(candidates, at: 0)
    }

    private func attemptOpen(_ candidates: [URL], at index: Int) {
        guard index < candidates.count else {
            log.notice("no app bundle opened — falling back to the URL")
            NSWorkspace.shared.open(CadenceAPI.appURL)
            return
        }

        let path = candidates[index]
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true

        NSWorkspace.shared.openApplication(at: path, configuration: config) { [weak self] _, error in
            if let error {
                log.notice("\(path.path, privacy: .public) did not open: \(error.localizedDescription, privacy: .public)")
                DispatchQueue.main.async { self?.attemptOpen(candidates, at: index + 1) }
            } else {
                log.notice("opened \(path.path, privacy: .public)")
            }
        }
    }
}

// MARK: - Live widget updates

/// Holds `/api/events` open and reloads the widget whenever the day changes.
final class EventWatcher {
    private var task: Task<Void, Never>?
    private var reloadWork: DispatchWorkItem?

    func start() {
        guard task == nil else { return }
        task = Task.detached { [weak self] in
            while !Task.isCancelled {
                do {
                    try await self?.consume()
                } catch {
                    // Server not up yet, or the stream dropped.
                }
                try? await Task.sleep(nanoseconds: 5_000_000_000)
            }
        }
    }

    private func consume() async throws {
        guard let url = URL(string: "\(CadenceAPI.origin)/api/events") else { return }
        var request = URLRequest(url: url)
        request.timeoutInterval = .infinity
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")

        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        log.notice("event stream connected")
        scheduleReload()

        for try await line in bytes.lines {
            guard line.hasPrefix("event:") else { continue }
            let name = line.dropFirst("event:".count).trimmingCharacters(in: .whitespaces)
            switch name {
            case "sessions-changed", "reminder", "missed", "feeds-synced",
                 "break-start", "break-end", "session-finished":
                scheduleReload()
            default:
                break
            }
        }
    }

    /// Coalesce bursts into a single reload — WidgetKit rate-limits them.
    private func scheduleReload() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.reloadWork?.cancel()
            let work = DispatchWorkItem {
                WidgetCenter.shared.reloadAllTimelines()
                log.notice("widget reloaded from event stream")
            }
            self.reloadWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: work)
        }
    }
}
