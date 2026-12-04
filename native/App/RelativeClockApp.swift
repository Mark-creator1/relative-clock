import SwiftUI
import WidgetKit

@main struct RelativeClockCompanion: App {
    @StateObject private var model = ClockAppModel()
    @Environment(\.scenePhase) private var scenePhase
    var body: some Scene {
        WindowGroup("相对时钟连接") {
            NavigationStack {
                Form {
                    Section("共享空间") {
                        if model.connected {
                            Text("已连接到原网页的共享时钟")
                            if let snapshot = model.snapshot {
                                Text("上次读取：\(snapshot.fetchedAt.formatted(date: .abbreviated, time: .shortened))").font(.footnote).foregroundStyle(.secondary)
                            }
                            Button("同步最新起床记录") { Task { await model.refresh() } }.disabled(model.busy)
                            Button("在此打开原网页") { Task { await model.openWeb() } }.disabled(model.busy)
                            Button("断开本机小组件", role: .destructive) { Task { await model.disconnect() } }.disabled(model.busy)
                        } else {
                            SecureField("私密同步码或邀请链接", text: $model.input)
                                .autocorrectionDisabled()
                                #if os(iOS)
                                .textInputAutocapitalization(.never)
                                #endif
                            Button(model.busy ? "正在连接…" : "连接") { Task { await model.connect() } }.disabled(model.busy || model.input.isEmpty)
                        }
                        Text(model.status).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    Section("添加小组件") {
                        #if os(iOS)
                        Text("连接后回到主屏幕，长按空白处 → 编辑 → 添加小组件 → 搜索“相对时钟” → 添加小尺寸。")
                        #else
                        Text("连接后右键桌面 → 编辑小组件 → 搜索“相对时钟”，把小尺寸拖到桌面。")
                        #endif
                    }
                    Section("走时与新一天") {
                        Text("小组件只显示 HH:mm，跟随系统深浅色。走时由系统动态文本完成，不需要网页一直开着。")
                        Text("在这里打开原网页并开始新一天，可及时通知本机小组件。独立 Safari 或其他设备修改后，后台接收时间由苹果调度，可能延迟；打开此程序会主动同步。")
                        Text("默认起始为 07:00；若网页改过个人起始时间，小组件忠实使用同一记录。")
                    }.font(.footnote)
                }
                .formStyle(.grouped)
                .navigationTitle("相对时钟连接")
                .sheet(isPresented: $model.showWeb) {
                    NavigationStack {
                        OriginalClockWebView(code: model.webCode, model: model)
                            .navigationTitle("相对时钟")
                            .toolbar { Button("完成") { model.showWeb = false; Task { await model.refresh() } } }
                    }
                    #if os(macOS)
                    .frame(minWidth: 700, minHeight: 650)
                    #endif
                }
                .task { await model.start() }
                .onOpenURL { url in if url.scheme == "relativeclock" { Task { await model.refresh() } } }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active { Task { await model.refresh() } }
                    if phase == .background { WidgetCenter.shared.reloadTimelines(ofKind: "RelativeClockWidget") }
                }
                #if os(macOS)
                .frame(minWidth: 420, minHeight: 520)
                #endif
            }
        }
        #if os(macOS)
        .defaultSize(width: 460, height: 560)
        #endif
    }
}
