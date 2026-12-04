import Foundation

public struct ClockAnchor: Codable, Equatable, Sendable {
    public let id: String
    public let wakeAt: Double // Unix milliseconds, exactly as saved by the website.
    public let startMinutes: Int
    public init(id: String, wakeAt: Double, startMinutes: Int) throws {
        guard !id.isEmpty, id.utf16.count <= 80, wakeAt.isFinite,
              (946_684_800_000...4_102_444_800_000).contains(wakeAt), (0..<1440).contains(startMinutes) else { throw ClockError.invalidData }
        self.id = id; self.wakeAt = wakeAt; self.startMinutes = startMinutes
    }
    public func validated() throws -> Self { try .init(id: id, wakeAt: wakeAt, startMinutes: startMinutes) }
    public var wakeDate: Date { Date(timeIntervalSince1970: wakeAt / 1000) }
    public func minute(at date: Date) -> Int {
        let elapsed = max(0, date.timeIntervalSince1970 * 1000 - wakeAt)
        return (startMinutes + Int(floor(elapsed / 60_000))) % 1440
    }
    public func text(at date: Date) -> String { String(format: "%02d:%02d", minute(at: date) / 60, minute(at: date) % 60) }
    /// Zero for the relative day containing this date; retains subsecond phase.
    public func cycleOrigin(at date: Date) -> Date {
        let zero = wakeDate.addingTimeInterval(-Double(startMinutes) * 60)
        let days = floor(max(0, date.timeIntervalSince(wakeDate)) / 86400 + Double(startMinutes) / 1440)
        return zero.addingTimeInterval(days * 86400)
    }
    public static var minuteFormat: Duration.TimeFormatStyle {
        .init(pattern: .hourMinute(padHourToLength: 2, roundSeconds: .down), locale: Locale(identifier: "en_US_POSIX"))
    }
}
public struct ClockStamp: Codable, Equatable, Comparable, Sendable {
    public let counter: Int64
    public let actor: String
    public init(counter: Int64, actor: String) throws {
        guard (1...9_007_199_254_739_991).contains(counter), actor.range(of: "^[A-Za-z0-9_-]{1,80}$", options: .regularExpression) != nil else { throw ClockError.invalidData }
        self.counter = counter; self.actor = actor
    }
    public static func < (lhs: Self, rhs: Self) -> Bool { lhs.counter == rhs.counter ? lhs.actor < rhs.actor : lhs.counter < rhs.counter }
    public init(from decoder: Decoder) throws {
        var values = try decoder.unkeyedContainer()
        let counter = try values.decode(Int64.self), actor = try values.decode(String.self)
        guard values.isAtEnd else { throw ClockError.invalidData }
        try self.init(counter: counter, actor: actor)
    }
    public func encode(to encoder: Encoder) throws { var values = encoder.unkeyedContainer(); try values.encode(counter); try values.encode(actor) }
}
public struct ClockSnapshot: Codable, Equatable, Sendable {
    public let anchor: ClockAnchor
    public let stamp: ClockStamp
    public let fetchedAt: Date
    public init(anchor: ClockAnchor, stamp: ClockStamp, fetchedAt: Date) { self.anchor = anchor; self.stamp = stamp; self.fetchedAt = fetchedAt }
    public func validated() throws -> Self {
        _ = try anchor.validated(); _ = try ClockStamp(counter: stamp.counter, actor: stamp.actor)
        guard fetchedAt.timeIntervalSince1970.isFinite else { throw ClockError.invalidData }
        return self
    }
    public static func newest(_ snapshots: [Self]) throws -> Self? {
        let valid = try snapshots.map { try $0.validated() }
        guard let best = valid.max(by: { $0.stamp == $1.stamp ? $0.fetchedAt < $1.fetchedAt : $0.stamp < $1.stamp }) else { return nil }
        guard !valid.contains(where: { $0.stamp == best.stamp && $0.anchor != best.anchor }) else { throw ClockError.conflictingVersion }
        return best
    }
}
public enum ClockError: LocalizedError, Equatable {
    case invalidCode, invalidData, wrongCode, emptySpace, network, invalidResponse, tooLarge, keychain(Int32), missingSigningGroup, conflictingVersion, cancelled
    public var errorDescription: String? {
        switch self {
        case .invalidCode: return "请粘贴完整的私密同步码或相对时钟邀请链接。"
        case .invalidData, .invalidResponse: return "同步记录无法验证，已保留上次有效的起床记录。"
        case .wrongCode: return "同步码不正确，或无法解密这份共享数据。"
        case .emptySpace: return "共享空间尚无记录。请先在原网页连接同步，再回到这里。"
        case .network: return "暂时无法连接同步服务。已有起床记录仍可在本机走时。"
        case .tooLarge: return "共享数据超过原生读取上限，已保留上次有效记录。"
        case .keychain(let status): return "安全存储暂不可用（\(status)）。请检查两个目标的签名团队和 Keychain Sharing。"
        case .missingSigningGroup: return "尚未配置共享钥匙串签名。请按安装说明选择同一个开发团队。"
        case .conflictingVersion: return "同一同步版本包含不同起床记录，已停止覆盖。"
        case .cancelled: return "连接已取消。"
        }
    }
}
