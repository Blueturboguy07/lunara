import Capacitor
import WebKit

@objc(LunaraBridgeViewController)
final class LunaraBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LunaraNativePlugin())

        // "Report a Bug" shows the system and the phone model. A web view hides both.
        var system = utsname()
        uname(&system)
        let model = withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        webView?.configuration.userContentController.addUserScript(WKUserScript(
            source: "window.publikReportOS = 'iOS \(UIDevice.current.systemVersion), \(model)'",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
    }
}
