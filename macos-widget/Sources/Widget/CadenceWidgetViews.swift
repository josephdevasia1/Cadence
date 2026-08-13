import SwiftUI
import WidgetKit

private let timeFormatter: DateFormatter = {
    let formatter = DateFormatter()
    formatter.dateFormat = "h:mm a"
    formatter.amSymbol = "AM"
    formatter.pmSymbol = "PM"
    return formatter
}()

private func shortTime(_ date: Date) -> String {
    timeFormatter.string(from: date)
}

// MARK: - Pieces

struct StreakBadge: View {
    let streak: Int
    var compact = false

    var body: some View {
        HStack(spacing: 5) {
            Text("🔥").font(.system(size: compact ? 13 : 15))
            Text("\(streak)")
                .font(.system(size: compact ? 17 : 22, weight: .bold, design: .rounded))
                .foregroundStyle(LinearGradient.cadenceFlame)
            Text(streak == 1 ? "day" : "days")
                .font(.system(size: compact ? 10 : 11, weight: .medium))
                .foregroundStyle(.secondary)
        }
        .padding(.horizontal, compact ? 9 : 11)
        .padding(.vertical, compact ? 5 : 6)
        .background(
            Capsule().fill(Color.cadenceFlame.opacity(0.14))
        )
        .overlay(
            Capsule().strokeBorder(Color.cadenceFlame.opacity(0.28), lineWidth: 1)
        )
    }
}

struct LevelBar: View {
    let snapshot: WidgetSnapshot

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text("Level \(snapshot.level)")
                    .font(.system(size: 11, weight: .semibold))
                Spacer()
                Text("\(snapshot.toNext) XP")
                    .font(.system(size: 10))
                    .foregroundStyle(.tertiary)
            }
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule().fill(.quaternary)
                    Capsule()
                        .fill(LinearGradient.cadenceAccent)
                        .frame(width: geometry.size.width * snapshot.levelProgress)
                }
            }
            .frame(height: 5)
        }
    }
}

struct SessionRow: View {
    let session: WidgetSession
    var dense = false

    var body: some View {
        HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 2)
                .fill(Color(hex: session.color))
                .frame(width: 2.5)
                .opacity(session.isDone ? 0.4 : 1)

            Text(shortTime(session.start))
                .font(.system(size: dense ? 10 : 11, weight: .semibold, design: .rounded))
                .foregroundStyle(.secondary)
                .frame(width: dense ? 52 : 58, alignment: .leading)

            Text(session.title)
                .font(.system(size: dense ? 11 : 12, weight: .medium))
                .lineLimit(1)
                .strikethrough(session.isDone, color: .secondary)
                .foregroundStyle(session.isDone ? .secondary : .primary)

            Spacer(minLength: 2)

            if let marker = session.marker {
                Text(marker)
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(
                        session.isDone ? Color.cadenceSuccess
                            : session.isMissed ? Color.cadencePink : Color.cadenceFlame
                    )
            }
        }
        .frame(height: dense ? 18 : 21)
        .opacity(session.isDone ? 0.6 : 1)
    }
}

/// Shown when the server is not reachable — the common case being that the Mac
/// just woke up, or the launchd agent is not installed.
struct OfflineView: View {
    var body: some View {
        VStack(spacing: 6) {
            Text("⏸")
                .font(.system(size: 22))
            Text("Cadence isn't running")
                .font(.system(size: 12, weight: .semibold))
            Text("Start it with `npm run serve`")
                .font(.system(size: 10))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .padding(8)
    }
}

struct EmptyDayView: View {
    let snapshot: WidgetSnapshot

    var body: some View {
        VStack(spacing: 5) {
            Text(snapshot.studiedToday ? "✅" : "🌱")
                .font(.system(size: 20))
            Text(snapshot.studiedToday ? "Streak secured" : "Nothing planned today")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }
}

// MARK: - Families

struct SmallWidgetView: View {
    let snapshot: WidgetSnapshot

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                Text("🔥").font(.system(size: 17))
                Text("\(snapshot.streak)")
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                    .foregroundStyle(LinearGradient.cadenceFlame)
            }
            Text(snapshot.streak == 1 ? "day streak" : "day streak")
                .font(.system(size: 10, weight: .medium))
                .foregroundStyle(.secondary)

            Spacer(minLength: 6)

            if snapshot.totalToday > 0 {
                Text("\(snapshot.doneToday)/\(snapshot.totalToday) done today")
                    .font(.system(size: 11, weight: .semibold))
                if let next = snapshot.upcoming.first {
                    Text("\(shortTime(next.start))  \(next.title)")
                        .font(.system(size: 10))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            } else {
                Text(snapshot.studiedToday ? "Streak secured" : "Nothing planned")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(.secondary)
            }

            Spacer(minLength: 6)
            LevelBar(snapshot: snapshot)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

struct MediumWidgetView: View {
    let snapshot: WidgetSnapshot

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 3) {
                    Text("🔥").font(.system(size: 14))
                    Text("\(snapshot.streak)")
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .foregroundStyle(LinearGradient.cadenceFlame)
                }
                Text("day streak")
                    .font(.system(size: 9.5, weight: .medium))
                    .foregroundStyle(.secondary)

                Spacer(minLength: 8)

                Text("\(snapshot.doneToday)/\(snapshot.totalToday)")
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                Text("done today")
                    .font(.system(size: 9.5))
                    .foregroundStyle(.secondary)

                Spacer(minLength: 8)
                LevelBar(snapshot: snapshot)
            }
            .frame(width: 96)

            Divider().opacity(0.4)

            VStack(alignment: .leading, spacing: 3) {
                if snapshot.sessions.isEmpty {
                    Spacer()
                    EmptyDayView(snapshot: snapshot)
                        .frame(maxWidth: .infinity)
                    Spacer()
                } else {
                    ForEach(snapshot.sessions.prefix(4)) { session in
                        SessionRow(session: session, dense: true)
                    }
                    if snapshot.sessions.count > 4 {
                        Text("+\(snapshot.sessions.count - 4) more")
                            .font(.system(size: 9.5))
                            .foregroundStyle(.tertiary)
                    }
                    Spacer(minLength: 0)
                }
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct LargeWidgetView: View {
    let snapshot: WidgetSnapshot

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center) {
                StreakBadge(streak: snapshot.streak)
                Spacer()
                VStack(alignment: .trailing, spacing: 1) {
                    Text("Level \(snapshot.level)")
                        .font(.system(size: 12, weight: .semibold))
                    Text("\(snapshot.toNext) XP to go")
                        .font(.system(size: 9.5))
                        .foregroundStyle(.tertiary)
                }
            }

            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule().fill(.quaternary)
                    Capsule()
                        .fill(LinearGradient.cadenceAccent)
                        .frame(width: geometry.size.width * snapshot.levelProgress)
                }
            }
            .frame(height: 5)

            if snapshot.sessions.isEmpty {
                Spacer()
                EmptyDayView(snapshot: snapshot).frame(maxWidth: .infinity)
                Spacer()
            } else {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(snapshot.sessions.prefix(7)) { session in
                        SessionRow(session: session)
                    }
                }
                Spacer(minLength: 0)
            }

            HStack(spacing: 6) {
                Text("\(snapshot.doneToday)/\(snapshot.totalToday) done")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(.secondary)

                if snapshot.pendingReviews > 0 {
                    Text("· \(snapshot.pendingReviews) to review")
                        .font(.system(size: 10, weight: .medium))
                        .foregroundStyle(Color.cadencePink)
                } else if let title = snapshot.nextEventTitle, let start = snapshot.nextEventStart {
                    Text("· next: \(shortTime(start)) \(title)")
                        .font(.system(size: 10))
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                }
                Spacer()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
