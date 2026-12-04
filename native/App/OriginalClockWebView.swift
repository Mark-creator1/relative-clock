import SwiftUI
import WebKit
#if os(macOS)
import AppKit
#else
import UIKit
#endif

struct OriginalClockWebView {
    let code: String?
    let model: ClockAppModel
    func makeCoordinator() -> Coordinator { Coordinator(model: model) }
    func makeWebView(coordinator: Coordinator) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        let controller = configuration.userContentController
        controller.add(coordinator, name: "relativeClockAnchor")
        if let code {
            let expected = String(data: try! JSONSerialization.data(withJSONObject: [code]), encoding: .utf8)!
            let script = """
            (() => {
              const expected = \(expected)[0]; let last = '';
              const post = () => { try {
                const pair = JSON.parse(localStorage.getItem('relative-clock.sync.v1') || 'null');
                const data = JSON.parse(localStorage.getItem('relative-clock.state.v2') || 'null');
                const day = pair?.doc?.day;
                if (pair?.code !== expected || !day || !data || data.day.id !== day.value.id || data.day.wakeAt !== day.value.wakeAt || data.day.startMinutes !== day.value.startMinutes) return;
                const anchor = {id: day.value.id, wakeAt: day.value.wakeAt, startMinutes: day.value.startMinutes};
                const payload = {anchor, stamp: day.stamp, fetchedAt: 0}; const signature = JSON.stringify(payload);
                if (signature === last) return; last = signature;
                window.webkit.messageHandlers.relativeClockAnchor.postMessage(payload);
              } catch (_) {} };
              const original = Storage.prototype.setItem;
              Storage.prototype.setItem = function(key, value) {
                const result = Reflect.apply(original, this, [key, value]);
                if (this === localStorage && (key === 'relative-clock.sync.v1' || key === 'relative-clock.state.v2')) queueMicrotask(post);
                return result;
              };
              addEventListener('storage', post); addEventListener('pageshow', post); post();
            })();
            """
            controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = coordinator; web.uiDelegate = coordinator
        let base = "https://mark-creator1.github.io/relative-clock/"
        web.load(URLRequest(url: URL(string: code.map { base + "#sync=" + $0 } ?? base)!))
        return web
    }
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        private weak var model: ClockAppModel?
        init(model: ClockAppModel) { self.model = model }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "relativeClockAnchor", message.frameInfo.isMainFrame,
                  message.frameInfo.securityOrigin.protocol == "https", message.frameInfo.securityOrigin.host == "mark-creator1.github.io", [0,443].contains(message.frameInfo.securityOrigin.port),
                  let object = message.body as? [String: Any] else { return }
            do {
                struct Payload: Decodable { let anchor: ClockAnchor; let stamp: ClockStamp }
                let payload = try JSONDecoder().decode(Payload.self, from: JSONSerialization.data(withJSONObject: object))
                let snapshot = try ClockSnapshot(anchor: payload.anchor, stamp: payload.stamp, fetchedAt: .now).validated()
                Task { @MainActor [weak model] in await model?.receiveFromWeb(snapshot) }
            } catch { /* Never log the page payload or invitation. */ }
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if url.scheme == "about" || (url.scheme == "https" && url.host == "mark-creator1.github.io" && (url.port == nil || url.port == 443) && (url.path == "/relative-clock" || url.path.hasPrefix("/relative-clock/"))) { decisionHandler(.allow) }
            else { decisionHandler(.cancel); openExternal(url) }
        }
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { openExternal(url) }; return nil
        }
        private func openExternal(_ url: URL) {
            guard url.scheme == "https" else { return }
            #if os(macOS)
            NSWorkspace.shared.open(url)
            #else
            UIApplication.shared.open(url)
            #endif
        }
    }
}
#if os(macOS)
extension OriginalClockWebView: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView { makeWebView(coordinator: context.coordinator) }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
    static func dismantleNSView(_ view: WKWebView, coordinator: Coordinator) { view.configuration.userContentController.removeScriptMessageHandler(forName: "relativeClockAnchor") }
}
#else
extension OriginalClockWebView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView { makeWebView(coordinator: context.coordinator) }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) { view.configuration.userContentController.removeScriptMessageHandler(forName: "relativeClockAnchor") }
}
#endif
