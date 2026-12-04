import SwiftUI
import WidgetKit

struct ClockEntry: TimelineEntry {
    let date: Date
    let cycleOrigin: Date?
    let fixedText: String?
    static let preview = ClockEntry(date: .now, cycleOrigin: nil, fixedText: "09:36")
}
struct ClockProvider: TimelineProvider {
    func placeholder(in context: Context) -> ClockEntry { .preview }
    func getSnapshot(in context: Context, completion: @escaping (ClockEntry) -> Void) {
        if context.isPreview { completion(.preview); return }
        Task {
            let snapshot = try? await ClockService.widget.get().cached()
            let tick = snapshot.map { TimelinePlan.ticks(anchor: $0.anchor, now: .now)[0] }
            completion(.init(date: .now, cycleOrigin: tick?.cycleOrigin, fixedText: tick?.fixedText))
        }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<ClockEntry>) -> Void) {
        Task {
            var snapshot = try? await ClockService.widget.get().cached()
            if let fresh = try? await ClockService.widget.get().refresh() { snapshot = fresh }
            // Re-read both lanes in case the app received a new day while HTTP was in flight.
            if let latest = try? await ClockService.widget.get().cached() { snapshot = latest }
            let now = Date()
            let entries: [ClockEntry]
            if let snapshot {
                entries = TimelinePlan.ticks(anchor: snapshot.anchor, now: now).map { .init(date: $0.date, cycleOrigin: $0.cycleOrigin, fixedText: $0.fixedText) }
            } else { entries = [.init(date: now, cycleOrigin: nil, fixedText: "--:--")] }
            // Request new wake data, not minute ticks. The OS decides actual execution.
            completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60))))
        }
    }
}
struct ClockWidgetView: View {
    let entry: ClockEntry
    @Environment(\.colorScheme) private var colorScheme
    var body: some View {
        ClockFace(cycleOrigin: entry.cycleOrigin, fixedText: entry.fixedText)
            .containerBackground(for: .widget) { ClockPalette.background(colorScheme) }
            .widgetURL(URL(string: "relativeclock://clock"))
    }
}
struct RelativeClockWidget: Widget {
    let kind = "RelativeClockWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ClockProvider()) { ClockWidgetView(entry: $0) }
            .configurationDisplayName("相对时钟")
            .description("只显示你的个人时间。请先在连接程序中输入私密同步码。")
            .supportedFamilies([.systemSmall])
            .contentMarginsDisabled()
            .containerBackgroundRemovable(false)
    }
}
@main struct RelativeClockWidgetBundle: WidgetBundle {
    var body: some Widget { RelativeClockWidget() }
}
