import Foundation
import XCTest
@testable import ClockCore

private final class MemoryStore: ClockStore, @unchecked Sendable {
    private let lock = NSLock()
    private var savedCode: String?
    private var snapshots: [String: ClockSnapshot] = [:]
    private let failWrites: Bool
    init(failWrites: Bool = false) { self.failWrites = failWrites }
    func code() throws -> String? { lock.lock(); defer { lock.unlock() }; return savedCode }
    func saveCode(_ code: String) throws { lock.lock(); defer { lock.unlock() }; if failWrites { throw ClockError.keychain(-1) }; savedCode = code }
    func clearCode() throws { lock.lock(); defer { lock.unlock() }; savedCode = nil; snapshots = [:] }
    func snapshot(code: String, lane: CacheLane) throws -> ClockSnapshot? { lock.lock(); defer { lock.unlock() }; return snapshots[code + lane.rawValue] }
    func saveSnapshot(_ snapshot: ClockSnapshot, code: String, lane: CacheLane) throws { lock.lock(); defer { lock.unlock() }; if failWrites { throw ClockError.keychain(-1) }; snapshots[code + lane.rawValue] = snapshot }
}
private struct StaticClient: ClockFetching {
    let value: ClockSnapshot?
    func fetch(code: String) async throws -> ClockSnapshot { guard let value else { throw ClockError.network }; return value }
}
private actor DelayedClient: ClockFetching {
    private var continuation: CheckedContinuation<ClockSnapshot, Error>?
    private(set) var entered = false
    func fetch(code: String) async throws -> ClockSnapshot { entered = true; return try await withCheckedThrowingContinuation { continuation = $0 } }
    func finish(_ value: ClockSnapshot) { continuation?.resume(returning: value); continuation = nil }
}
final class ClockServiceTests: XCTestCase {
    private let code = Data(repeating: 17, count: 32).base64URL
    private func snapshot(_ counter: Int64 = 1) throws -> ClockSnapshot {
        .init(anchor: try .init(id: "day-\(counter)", wakeAt: 1_796_382_123_456, startMinutes: 420), stamp: try .init(counter: counter, actor: "test"), fetchedAt: .now)
    }
    func testOfflineFailureKeepsCachedAnchor() async throws {
        let store = MemoryStore(), value = try snapshot(); try store.saveCode(code); try store.saveSnapshot(value, code: code, lane: .app)
        let service = ClockService(store: store, lane: .widget, client: StaticClient(value: nil))
        do { _ = try await service.refresh(); XCTFail("Expected network failure") } catch {}
        let cached = try await service.cached(); XCTAssertEqual(cached?.anchor, value.anchor)
    }
    func testStaleBackgroundResponseCannotOverwriteNewerAppLane() async throws {
        let store = MemoryStore(), old = try snapshot(), new = try snapshot(3); try store.saveCode(code)
        try store.saveSnapshot(new, code: code, lane: .app)
        let service = ClockService(store: store, lane: .widget, client: StaticClient(value: old))
        let refreshed = try await service.refresh(); XCTAssertEqual(refreshed?.stamp.counter, 3)
        let cached = try await service.cached(); XCTAssertEqual(cached?.anchor.id, "day-3")
    }
    func testInvalidConnectionDoesNotReplacePreviousCodeOrCache() async throws {
        let store = MemoryStore(), value = try snapshot(); try store.saveCode(code); try store.saveSnapshot(value, code: code, lane: .app)
        let service = ClockService(store: store, lane: .app, client: StaticClient(value: nil))
        do { _ = try await service.connect(Data(repeating: 22, count: 32).base64URL); XCTFail("Expected network failure") } catch {}
        XCTAssertEqual(try store.code(), code)
        let cached = try await service.cached(); XCTAssertEqual(cached?.anchor, value.anchor)
    }
    func testDisconnectCancelsAnInFlightPairing() async throws {
        let client = DelayedClient(), store = MemoryStore(), service = ClockService(store: store, lane: .app, client: client)
        let pending = Task { try await service.connect(code) }
        while !(await client.entered) { await Task.yield() }
        try await service.disconnect(); await client.finish(try snapshot())
        do { _ = try await pending.value; XCTFail("Expected cancellation") } catch { XCTAssertEqual(error as? ClockError, .cancelled) }
        XCTAssertNil(try store.code())
    }
    func testStorageFailureDoesNotReportConnected() async throws {
        let store = MemoryStore(failWrites: true), service = ClockService(store: store, lane: .app, client: StaticClient(value: try snapshot()))
        do { _ = try await service.connect(code); XCTFail("Expected storage failure") } catch {}
        XCTAssertNil(try store.code())
    }
    func testNativeCacheContainsNoCodeOrTaskPayload() throws {
        let raw = String(data: try JSONEncoder().encode(snapshot()), encoding: .utf8)!
        XCTAssertFalse(raw.contains(code)); XCTAssertFalse(raw.contains("tasks")); XCTAssertFalse(raw.contains("ciphertext"))
        XCTAssertTrue(raw.contains("wakeAt"))
    }
}
