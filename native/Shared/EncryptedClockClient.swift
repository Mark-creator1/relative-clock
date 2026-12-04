import CryptoKit
import Foundation

public enum SyncCode {
    public static func parse(_ input: String) throws -> String {
        var code = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if code.contains("://") {
            guard let url = URL(string: code), url.scheme == "https", url.host == "mark-creator1.github.io", url.port == nil || url.port == 443,
                  url.path == "/relative-clock" || url.path == "/relative-clock/", let fragment = url.fragment, fragment.hasPrefix("sync=") else { throw ClockError.invalidCode }
            code = String(fragment.dropFirst(5))
        }
        guard code.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil, let data = Data(base64URL: code), data.count == 32 else { throw ClockError.invalidCode }
        return data.base64URL
    }
    public static func fingerprint(_ code: String) -> String { SHA256.hash(data: Data(code.utf8)).map { String(format: "%02x", $0) }.joined() }
}
extension Data {
    public init?(base64URL: String) {
        let raw = base64URL.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: raw + String(repeating: "=", count: (4 - raw.count % 4) % 4))
    }
    public var base64URL: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
}
public struct ClockEnvelope: Codable, Sendable { public let version: Int; public let iv: String; public let ciphertext: String }
public struct EncryptedClockClient: Sendable {
    public static let endpoint = URL(string: "https://relative-clock-sync.mark-relative-clock-40d11.workers.dev/sync")!
    private let session: URLSession
    public init(session: URLSession? = nil) {
        if let session { self.session = session }
        else {
            let configuration = URLSessionConfiguration.ephemeral
            configuration.timeoutIntervalForRequest = 8; configuration.timeoutIntervalForResource = 12
            configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
            self.session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
        }
    }
    public static func keys(code: String) throws -> (authentication: String, encryption: SymmetricKey) {
        let normalized = try SyncCode.parse(code), master = SymmetricKey(data: Data(base64URL: normalized)!)
        func derive(_ purpose: String) -> SymmetricKey { HKDF<SHA256>.deriveKey(inputKeyMaterial: master, salt: Data("relative-clock-sync-v1".utf8), info: Data(purpose.utf8), outputByteCount: 32) }
        return (derive("authentication").withUnsafeBytes { Data($0).base64URL }, derive("encryption"))
    }
    public static func decode(_ envelope: ClockEnvelope, code: String, fetchedAt: Date = Date()) throws -> ClockSnapshot {
        guard envelope.version == 1, envelope.ciphertext.utf8.count <= 500_000,
              let iv = Data(base64URL: envelope.iv), iv.count == 12,
              let sealed = Data(base64URL: envelope.ciphertext), sealed.count >= 16 else { throw ClockError.invalidData }
        let key = try keys(code: code).encryption
        let plain: Data
        do { plain = try AES.GCM.open(.init(nonce: .init(data: iv), ciphertext: sealed.dropLast(16), tag: sealed.suffix(16)), using: key, authenticating: Data("relative-clock-shared-document-v1".utf8)) }
        catch { throw ClockError.wrongCode }
        struct DayRegister: Decodable { let stamp: ClockStamp; let value: ClockAnchor }
        struct Document: Decodable { let version: Int; let day: DayRegister }
        let document = try JSONDecoder().decode(Document.self, from: plain)
        guard document.version == 1 else { throw ClockError.invalidData }
        return try ClockSnapshot(anchor: document.day.value, stamp: document.day.stamp, fetchedAt: fetchedAt).validated()
    }
    public func fetch(code: String) async throws -> ClockSnapshot {
        let token = try Self.keys(code: code).authentication
        var request = URLRequest(url: Self.endpoint); request.httpMethod = "GET"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        do {
            let (bytes, response) = try await session.bytes(for: request)
            guard let http = response as? HTTPURLResponse else { throw ClockError.invalidResponse }
            if http.statusCode == 401 { throw ClockError.wrongCode }
            guard http.statusCode == 200 else { throw ClockError.network }
            guard response.expectedContentLength <= 512_000 else { throw ClockError.tooLarge }
            var data = Data(); data.reserveCapacity(16_384)
            for try await byte in bytes { data.append(byte); if data.count > 512_000 { throw ClockError.tooLarge } }
            struct Record: Decodable { let revision: Int64; let envelope: ClockEnvelope? }
            let record = try JSONDecoder().decode(Record.self, from: data)
            guard record.revision >= 0, record.revision <= 9_007_199_254_740_991 else { throw ClockError.invalidResponse }
            guard let envelope = record.envelope, record.revision > 0 else { throw ClockError.emptySpace }
            return try Self.decode(envelope, code: code)
        } catch let error as ClockError { throw error }
        catch { throw ClockError.network }
    }
}
private final class NoRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
