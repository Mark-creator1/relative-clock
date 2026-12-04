import Foundation

public struct ClockTick: Equatable, Sendable {
    public let date: Date
    public let cycleOrigin: Date?
    public let fixedText: String?
}
public enum TimelinePlan {
    /// Dynamic native duration text handles every minute. Entries only wrap the
    /// 24-hour dial; no per-minute extension wakeups or network requests.
    public static func ticks(anchor: ClockAnchor, now: Date, days: Int = 8) -> [ClockTick] {
        var entries = [ClockTick(date: now, cycleOrigin: now < anchor.wakeDate ? nil : anchor.cycleOrigin(at: now), fixedText: now < anchor.wakeDate ? anchor.text(at: now) : nil)]
        if now < anchor.wakeDate { entries.append(.init(date: anchor.wakeDate, cycleOrigin: anchor.cycleOrigin(at: anchor.wakeDate), fixedText: nil)) }
        let origin = anchor.cycleOrigin(at: max(now, anchor.wakeDate))
        for day in 1...max(1, min(days, 31)) {
            let boundary = origin.addingTimeInterval(Double(day) * 86400)
            if boundary > now { entries.append(.init(date: boundary, cycleOrigin: boundary, fixedText: nil)) }
        }
        return entries.sorted { $0.date < $1.date }
    }
}
