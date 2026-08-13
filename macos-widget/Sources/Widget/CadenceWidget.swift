import SwiftUI
import WidgetKit

// MARK: - Timeline

struct CadenceEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?

    /// Server unreachable — usually just means Cadence is not running yet.
    var isOffline: Bool { snapshot == nil }
}

struct CadenceProvider: TimelineProvider {
    func placeholder(in context: Context) -> CadenceEntry {
        CadenceEntry(date: Date(), snapshot: .sample)
    }

    /// Shown in the widget gallery — always use sample data so it looks alive.
    func getSnapshot(in context: Context, completion: @escaping (CadenceEntry) -> Void) {
        if context.isPreview {
            completion(CadenceEntry(date: Date(), snapshot: .sample))
            return
        }
        Task {
            let snapshot = try? await CadenceAPI.fetchSnapshot()
            completion(CadenceEntry(date: Date(), snapshot: snapshot ?? .sample))
        }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CadenceEntry>) -> Void) {
        Task {
            let snapshot = try? await CadenceAPI.fetchSnapshot()
            let now = Date()

            // Refresh sooner when something is about to start, so the widget is
            // accurate around session boundaries without burning the daily
            // refresh budget the rest of the time.
            let nextBoundary = snapshot?.sessions
                .flatMap { [$0.start, $0.end] }
                .filter { $0 > now }
                .min()

            let refreshAt: Date
            if snapshot == nil {
                refreshAt = now.addingTimeInterval(5 * 60)     // retry soon while offline
            } else if let boundary = nextBoundary, boundary < now.addingTimeInterval(15 * 60) {
                refreshAt = boundary.addingTimeInterval(30)
            } else {
                refreshAt = now.addingTimeInterval(15 * 60)
            }

            let entry = CadenceEntry(date: now, snapshot: snapshot)
            completion(Timeline(entries: [entry], policy: .after(refreshAt)))
        }
    }
}

// MARK: - Widget

struct CadenceWidgetEntryView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CadenceEntry

    var body: some View {
        Group {
            if let snapshot = entry.snapshot {
                switch family {
                case .systemSmall:  SmallWidgetView(snapshot: snapshot)
                case .systemLarge:  LargeWidgetView(snapshot: snapshot)
                default:            MediumWidgetView(snapshot: snapshot)
                }
            } else {
                OfflineView()
            }
        }
        .widgetURL(CadenceAPI.openURL)
        .containerBackground(for: .widget) {
            LinearGradient(
                colors: [Color(hex: "#12141f"), Color(hex: "#0a0b12")],
                startPoint: .top,
                endPoint: .bottom
            )
        }
    }
}

struct CadenceWidget: Widget {
    let kind = "CadenceWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: CadenceProvider()) { entry in
            CadenceWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("Cadence")
        .description("Your streak, today's study sessions, and what's next.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct CadenceWidgetBundle: WidgetBundle {
    var body: some Widget {
        CadenceWidget()
    }
}

// MARK: - Previews

#Preview("Small", as: .systemSmall) {
    CadenceWidget()
} timeline: {
    CadenceEntry(date: .now, snapshot: .sample)
}

#Preview("Medium", as: .systemMedium) {
    CadenceWidget()
} timeline: {
    CadenceEntry(date: .now, snapshot: .sample)
}

#Preview("Large", as: .systemLarge) {
    CadenceWidget()
} timeline: {
    CadenceEntry(date: .now, snapshot: .sample)
}
