import Foundation
import SwiftUI
import WidgetKit

@MainActor final class ClockAppModel: ObservableObject {
    @Published var input = ""
    @Published var snapshot: ClockSnapshot?
    @Published var connected = false
    @Published var busy = false
    @Published var status = "粘贴原网页的私密邀请链接，只需连接一次。"
    @Published var webCode: String?
    @Published var showWeb = false
    private let service = ClockService.app
    func start() async {
        #if DEBUG
        // Local Xcode/devicectl installation can pair without typing a secret
        // on the phone. The value exists only in this launch environment;
        // it is never compiled into the app, a URL, or a widget timeline.
        if let setupCode = ProcessInfo.processInfo.environment["RELATIVE_CLOCK_SETUP_CODE"], !setupCode.isEmpty {
            input = setupCode
            await connect()
            let result = connected ? "RelativeClock setup succeeded\n" : "RelativeClock setup failed\n"
            try? FileHandle.standardOutput.write(contentsOf: Data(result.utf8))
            return
        }
        #endif
        do {
            let service = try service.get()
            connected = try await service.connectionCode() != nil
            snapshot = try await service.cached()
            if connected { await refresh() }
        } catch { status = error.localizedDescription }
    }
    func connect() async {
        guard !busy else { return }; busy = true; defer { busy = false }
        do {
            snapshot = try await service.get().connect(input)
            input = ""; connected = true; status = "已连接。网页关闭后，小组件仍会按起床记录走时。"
            WidgetCenter.shared.reloadTimelines(ofKind: "RelativeClockWidget")
        } catch { status = error.localizedDescription }
    }
    func refresh() async {
        guard !busy else { return }; busy = true; defer { busy = false }
        do {
            snapshot = try await service.get().refresh()
            connected = try await service.get().connectionCode() != nil
            status = connected ? "已读取最新的共享起床记录。" : "请先连接同一个共享空间。"
            WidgetCenter.shared.reloadTimelines(ofKind: "RelativeClockWidget")
        } catch { status = error.localizedDescription }
    }
    func receiveFromWeb(_ snapshot: ClockSnapshot) async {
        do {
            let before = self.snapshot
            self.snapshot = try await service.get().receiveFromWeb(snapshot)
            if self.snapshot?.anchor != before?.anchor {
                status = "已收到网页的新起床记录。"
                WidgetCenter.shared.reloadTimelines(ofKind: "RelativeClockWidget")
            }
        } catch { status = error.localizedDescription }
    }
    func openWeb() async {
        do { webCode = try await service.get().connectionCode(); showWeb = true }
        catch { status = error.localizedDescription }
    }
    func disconnect() async {
        do {
            try await service.get().disconnect(); connected = false; snapshot = nil; input = ""; webCode = nil
            status = "已断开本机小组件；原网页和其他设备不受影响。"
            WidgetCenter.shared.reloadTimelines(ofKind: "RelativeClockWidget")
        } catch { status = error.localizedDescription }
    }
}
