import Foundation
import Security

public enum CacheLane: String, CaseIterable, Sendable { case app, widget }
public protocol ClockStore: Sendable {
    func code() throws -> String?
    func saveCode(_ code: String) throws
    func clearCode() throws
    func snapshot(code: String, lane: CacheLane) throws -> ClockSnapshot?
    func saveSnapshot(_ snapshot: ClockSnapshot, code: String, lane: CacheLane) throws
}
/// App and extension share only these Keychain items. No App Group, iCloud,
/// new server, or secrets in UserDefaults / widget timeline entries are needed.
public final class KeychainClockStore: ClockStore, @unchecked Sendable {
    private let group: String
    private let service = "com.markcreator.relativeclock.native.v1"
    public init(group: String) throws {
        guard !group.isEmpty, !group.contains("$("), group.contains(".") else { throw ClockError.missingSigningGroup }
        self.group = group
    }
    public convenience init(bundle: Bundle = .main) throws {
        try self.init(group: bundle.object(forInfoDictionaryKey: "ClockKeychainGroup") as? String ?? "")
    }
    private func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: account, kSecAttrAccessGroup as String: group,
         kSecUseDataProtectionKeychain as String: true]
    }
    private func read(_ account: String) throws -> Data? {
        var q = query(account); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?; let status = SecItemCopyMatching(q as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw ClockError.keychain(status) }
        return data
    }
    private func write(_ account: String, _ data: Data) throws {
        let q = query(account)
        let values: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(q as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound {
            var item = q; values.forEach { item[$0.key] = $0.value }
            let added = SecItemAdd(item as CFDictionary, nil)
            guard added == errSecSuccess else { throw ClockError.keychain(added) }
        } else if status != errSecSuccess { throw ClockError.keychain(status) }
    }
    public func code() throws -> String? {
        guard let data = try read("connection"), let text = String(data: data, encoding: .utf8) else { return nil }
        return try SyncCode.parse(text)
    }
    public func saveCode(_ code: String) throws { try write("connection", Data(SyncCode.parse(code).utf8)) }
    public func clearCode() throws {
        let previous = try code(), status = SecItemDelete(query("connection") as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw ClockError.keychain(status) }
        if let previous { for lane in CacheLane.allCases { SecItemDelete(query(cacheKey(previous, lane)) as CFDictionary) } }
    }
    private func cacheKey(_ code: String, _ lane: CacheLane) -> String { "snapshot.\(lane.rawValue).\(SyncCode.fingerprint(code))" }
    public func snapshot(code: String, lane: CacheLane) throws -> ClockSnapshot? {
        guard let data = try read(cacheKey(code, lane)) else { return nil }
        return try JSONDecoder().decode(ClockSnapshot.self, from: data).validated()
    }
    public func saveSnapshot(_ snapshot: ClockSnapshot, code: String, lane: CacheLane) throws {
        try write(cacheKey(code, lane), JSONEncoder().encode(snapshot.validated()))
    }
}
public protocol ClockFetching: Sendable { func fetch(code: String) async throws -> ClockSnapshot }
extension EncryptedClockClient: ClockFetching {}
public actor ClockService {
    public static let app = Result { ClockService(store: try KeychainClockStore(), lane: .app) }
    public static let widget = Result { ClockService(store: try KeychainClockStore(), lane: .widget) }
    private let store: ClockStore
    private let client: ClockFetching
    private let lane: CacheLane
    private var generation = 0
    public init(store: ClockStore, lane: CacheLane, client: ClockFetching = EncryptedClockClient()) { self.store = store; self.lane = lane; self.client = client }
    public func connectionCode() throws -> String? { try store.code() }
    public func cached() throws -> ClockSnapshot? { guard let code = try store.code() else { return nil }; return try cached(code: code) }
    private func cached(code: String) throws -> ClockSnapshot? { try ClockSnapshot.newest(CacheLane.allCases.compactMap { try store.snapshot(code: code, lane: $0) }) }
    private func commit(_ snapshot: ClockSnapshot, code: String) throws -> ClockSnapshot {
        let newest = try ClockSnapshot.newest([cached(code: code), snapshot].compactMap { $0 })!
        // Each process owns a separate lane. A stale background HTTP response
        // cannot overwrite the app's newer bridge record in another process.
        try store.saveSnapshot(newest, code: code, lane: lane); return newest
    }
    public func connect(_ input: String) async throws -> ClockSnapshot {
        let code = try SyncCode.parse(input); generation += 1; let expected = generation
        let remote = try await client.fetch(code: code)
        guard expected == generation else { throw ClockError.cancelled }
        let snapshot = try commit(remote, code: code)
        try store.saveCode(code); return snapshot
    }
    public func refresh() async throws -> ClockSnapshot? {
        guard let code = try store.code() else { return nil }; let expected = generation
        let remote = try await client.fetch(code: code)
        guard expected == generation, try store.code() == code else { throw ClockError.cancelled }
        return try commit(remote, code: code)
    }
    public func receiveFromWeb(_ snapshot: ClockSnapshot) throws -> ClockSnapshot? {
        guard let code = try store.code() else { return nil }
        return try commit(snapshot.validated(), code: code)
    }
    public func disconnect() throws { generation += 1; try store.clearCode() }
}
