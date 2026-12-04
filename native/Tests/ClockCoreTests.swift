import XCTest
@testable import ClockCore

final class ClockCoreTests: XCTestCase {
    private let wake = 1_796_382_123_456.0
    private func anchor(start: Int = 420) throws -> ClockAnchor { try .init(id: "test-day", wakeAt: wake, startMinutes: start) }
    func testWebsiteArithmeticAnd24HourWrap() throws {
        let a = try anchor()
        for (elapsed, text) in [(0.0,"07:00"),(59_999,"07:00"),(60_000,"07:01"),(9_360_000,"09:36"),(61_200_000,"00:00"),(86_400_000,"07:00"),(93_600_000,"09:00")] {
            XCTAssertEqual(a.text(at: Date(timeIntervalSince1970: (wake + elapsed) / 1000)), text)
        }
        XCTAssertEqual(a.text(at: Date(timeIntervalSince1970: (wake - 60_000) / 1000)),"07:00")
    }
    func testSystemDurationFormatHasPaddedHoursAndNoSeconds() throws {
        XCTAssertEqual(ClockAnchor.minuteFormat.format(.milliseconds(25_200_000)), "07:00")
        XCTAssertEqual(ClockAnchor.minuteFormat.format(.milliseconds(34_560_000)), "09:36")
        XCTAssertEqual(ClockAnchor.minuteFormat.format(.milliseconds(86_399_999)), "23:59")
        XCTAssertEqual(ClockAnchor.minuteFormat.format(.milliseconds(59_999)), "00:00")
        let roundTrip = try JSONDecoder().decode(Duration.TimeFormatStyle.self, from: JSONEncoder().encode(ClockAnchor.minuteFormat))
        XCTAssertEqual(roundTrip.format(.milliseconds(34_560_999)), "09:36")
    }
    func testPlanPreservesWakeSecondsAndBuildsMidnightBoundariesOffline() throws {
        let a = try anchor(), now = a.wakeDate.addingTimeInterval(13)
        let ticks = TimelinePlan.ticks(anchor: a, now: now)
        XCTAssertEqual(ticks.count, 9)
        XCTAssertEqual(ticks[1].date.timeIntervalSince(a.wakeDate), 17 * 3600, accuracy: 0.000001)
        XCTAssertEqual(a.text(at: ticks[1].date), "00:00")
        for tick in ticks {
            let origin = try XCTUnwrap(tick.cycleOrigin)
            let elapsed = Duration.seconds(tick.date.timeIntervalSince(origin))
            XCTAssertEqual(ClockAnchor.minuteFormat.format(elapsed), a.text(at: tick.date))
        }
        let afterThreeDays = a.wakeDate.addingTimeInterval(3 * 86400 + 3600)
        XCTAssertEqual(a.text(at: afterThreeDays), "08:00")
        XCTAssertEqual(afterThreeDays.timeIntervalSince(a.cycleOrigin(at: afterThreeDays)), 8 * 3600, accuracy: 0.000001)
    }
    func testFutureWakeIsClampedUntilWakeAndCustomStartIsPreserved() throws {
        let a = try anchor(start: 570), ticks = TimelinePlan.ticks(anchor: a, now: a.wakeDate.addingTimeInterval(-60))
        XCTAssertEqual(ticks.first?.fixedText, "09:30"); XCTAssertNil(ticks.first?.cycleOrigin)
        XCTAssertEqual(ticks[1].date, a.wakeDate)
    }
    func testCodeValidationAndWebCryptoInteroperability() throws {
        struct Fixture: Decodable { let code: String; let authentication: String; let envelope: ClockEnvelope }
        let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: Bundle.module.url(forResource: "CryptoFixture", withExtension: "json")!))
        XCTAssertEqual(try SyncCode.parse("https://mark-creator1.github.io/relative-clock/#sync=\(fixture.code)"), fixture.code)
        XCTAssertThrowsError(try SyncCode.parse("https://evil.example/#sync=\(fixture.code)"))
        XCTAssertEqual(try EncryptedClockClient.keys(code: fixture.code).authentication, fixture.authentication)
        let snapshot = try EncryptedClockClient.decode(fixture.envelope, code: fixture.code)
        XCTAssertEqual(snapshot.anchor.wakeAt, wake); XCTAssertEqual(snapshot.anchor.startMinutes, 420)
        XCTAssertThrowsError(try EncryptedClockClient.decode(fixture.envelope, code: Data(repeating: 22, count: 32).base64URL))
    }
    func testLamportVersionsAndIndependentCacheLanesNeverRegress() throws {
        let a = try anchor(), old = ClockSnapshot(anchor: a, stamp: try .init(counter: 1, actor: "a"), fetchedAt: .now)
        let b = try ClockAnchor(id: "new-day", wakeAt: wake + 500, startMinutes: 420)
        let new = ClockSnapshot(anchor: b, stamp: try .init(counter: 2, actor: "a"), fetchedAt: .now)
        XCTAssertEqual(try ClockSnapshot.newest([new,old])?.anchor.id, "new-day")
        let corrupt = ClockSnapshot(anchor: b, stamp: old.stamp, fetchedAt: .now)
        XCTAssertThrowsError(try ClockSnapshot.newest([old,corrupt]))
        XCTAssertThrowsError(try ClockAnchor(id: "", wakeAt: wake, startMinutes: 420))
        XCTAssertThrowsError(try ClockAnchor(id: "x", wakeAt: wake, startMinutes: 1440))
    }
}
