import Foundation
import SwiftUI

// MARK: - Model
//
// Mirrors GET /api/widget from the Cadence server. Kept flat and small so a
// widget timeline refresh stays cheap.

struct WidgetSession: Codable, Identifiable, Hashable {
    let id: String
    let title: String
    let start: Date
    let end: Date
    let status: String
    let isMakeup: Bool
    let color: String

    var isDone: Bool { status == "done" }
    var isMissed: Bool { status == "missed" }

    /// Trailing marker shown after the title, matching the web app.
    var marker: String? {
        if isDone { return "✓" }
        if isMissed { return "!" }
        if isMakeup { return "↻" }
        return nil
    }
}

struct WidgetSnapshot: Codable, Hashable {
    let streak: Int
    let longestStreak: Int
    let studiedToday: Bool
    let level: Int
    let intoLevel: Int
    let levelSpan: Int
    let toNext: Int
    let doneToday: Int
    let totalToday: Int
    let pendingReviews: Int
    let nextEventTitle: String?
    let nextEventStart: Date?
    let sessions: [WidgetSession]
    let updatedAt: Date

    var levelProgress: Double {
        guard levelSpan > 0 else { return 0 }
        return min(1, max(0.02, Double(intoLevel) / Double(levelSpan)))
    }

    /// Sessions still ahead of us today, then anything already finished.
    var upcoming: [WidgetSession] {
        sessions.filter { $0.end > Date() && !$0.isDone }
    }
}

// MARK: - Decoding

extension JSONDecoder {
    /// The server emits ISO-8601 with fractional seconds; be lenient anyway.
    static let cadence: JSONDecoder = {
        let decoder = JSONDecoder()

        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]

        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let text = try container.decode(String.self)
            if let date = fractional.date(from: text) { return date }
            if let date = plain.date(from: text) { return date }
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Unrecognised date: \(text)"
            )
        }
        return decoder
    }()
}

// MARK: - API

enum CadenceAPI {
    /// Must match CADENCE_PORT in the server's .env (default 48080).
    static let origin = "http://localhost:48080"

    static var appURL: URL { URL(string: origin)! }

    /// Clicking the widget goes here. macOS hands it to the containing app,
    /// which forwards straight on to the real Cadence app.
    static var openURL: URL { URL(string: "cadence://open")! }
    private static var widgetURL: URL { URL(string: "\(origin)/api/widget")! }

    static func fetchSnapshot() async throws -> WidgetSnapshot {
        var request = URLRequest(url: widgetURL)
        // Widgets should never sit blocked on a server that is not running.
        request.timeoutInterval = 8
        request.cachePolicy = .reloadIgnoringLocalCacheData

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder.cadence.decode(WidgetSnapshot.self, from: data)
    }
}

// MARK: - Colour helpers

extension Color {
    /// Accepts "#8b93ff" or "8b93ff"; falls back to the Cadence accent.
    init(hex: String) {
        let cleaned = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        var value: UInt64 = 0
        guard cleaned.count == 6, Scanner(string: cleaned).scanHexInt64(&value) else {
            self = Color(red: 0.486, green: 0.514, blue: 1.0)
            return
        }
        self = Color(
            red: Double((value & 0xFF0000) >> 16) / 255,
            green: Double((value & 0x00FF00) >> 8) / 255,
            blue: Double(value & 0x0000FF) / 255
        )
    }

    static let cadenceAccent = Color(hex: "#7c83ff")
    static let cadenceTeal = Color(hex: "#45cfc0")
    static let cadenceFlame = Color(hex: "#ff9f4a")
    static let cadencePink = Color(hex: "#ff5f8f")
    static let cadenceSuccess = Color(hex: "#46d68a")
}

extension LinearGradient {
    static let cadenceFlame = LinearGradient(
        colors: [Color(hex: "#ffb648"), Color(hex: "#ff7a4a"), Color(hex: "#ff5f8f")],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )

    static let cadenceAccent = LinearGradient(
        colors: [Color(hex: "#7c83ff"), Color(hex: "#9a6bff"), Color(hex: "#45cfc0")],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )
}

// MARK: - Sample data (previews and the placeholder state)

extension WidgetSnapshot {
    static var sample: WidgetSnapshot {
        let now = Date()
        let calendar = Calendar.current
        func at(_ hour: Int, _ minute: Int = 0) -> Date {
            calendar.date(bySettingHour: hour, minute: minute, second: 0, of: now) ?? now
        }

        return WidgetSnapshot(
            streak: 6,
            longestStreak: 11,
            studiedToday: true,
            level: 3,
            intoLevel: 145,
            levelSpan: 220,
            toNext: 75,
            doneToday: 1,
            totalToday: 3,
            pendingReviews: 0,
            nextEventTitle: "CS301 Lecture",
            nextEventStart: at(15),
            sessions: [
                WidgetSession(id: "1", title: "Compiler notes review", start: at(9),
                              end: at(10, 30), status: "done", isMakeup: false, color: "#45cfc0"),
                WidgetSession(id: "2", title: "Problem set 4", start: at(16),
                              end: at(17, 30), status: "planned", isMakeup: false, color: "#ff7ab6"),
                WidgetSession(id: "3", title: "Dragon Book ch.4", start: at(19),
                              end: at(20), status: "planned", isMakeup: true, color: "#ffb86b"),
            ],
            updatedAt: now
        )
    }
}
