import XCTest

/// The bug button on an iPhone simulator: the icon menu, the keyboard, the picture picker, a failure, a sent report.
final class BugTest: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "app.lunara.mobile"), home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    var n = 0
    override func setUp() { continueAfterFailure = true }

    /// GET on the fake server (a plain socket: no transport rules).
    @discardableResult func ask(_ path: String) -> String {
        let s = socket(AF_INET, SOCK_STREAM, 0); defer { close(s) }
        var a = sockaddr_in(); a.sin_family = sa_family_t(AF_INET); a.sin_port = in_port_t(18787).bigEndian; a.sin_addr.s_addr = inet_addr("127.0.0.1")
        guard withUnsafePointer(to: &a, { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(s, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }) == 0 else { return "no server" }
        let q = "GET \(path) HTTP/1.0\r\n\r\n"; _ = q.withCString { send(s, $0, strlen($0), 0) }
        var all = Data(), b = [UInt8](repeating: 0, count: 65536); while true { let k = recv(s, &b, b.count, 0); if k <= 0 { break }; all.append(contentsOf: b[0..<k]) }
        return String(decoding: all, as: UTF8.self).components(separatedBy: "\r\n\r\n").dropFirst().joined()
    }
    func shot(_ name: String) { n += 1; let p = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); p.name = String(format: "%02d-", n) + name; p.lifetime = .keepAlways; add(p) }
    func check(_ ok: Bool, _ text: String) { print("BUG \(ok ? "ok   " : "WRONG") \(text)"); XCTAssertTrue(ok, text) }
    func web(_ name: String, begins: Bool = false) -> XCUIElement { app.webViews.descendants(matching: .any).matching(NSPredicate(format: begins ? "label BEGINSWITH %@ OR value BEGINSWITH %@" : "label == %@ OR value == %@", name, name)).firstMatch }
    func tap(_ name: String) { let e = web(name); guard e.waitForExistence(timeout: 12) else { shot("not-found"); return check(false, "not found: \(name)") }; if e.isHittable { e.tap() } else { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }; usleep(700_000) }
    func also() { for e in app.webViews.staticTexts.allElementsBoundByIndex where e.label.hasPrefix("Opencycle 0") || e.label.hasPrefix("Pages:") || e.label.hasPrefix("Messages:") { print("BUG ALSO SENT: \(e.label.debugDescription)") } }

    /// Long press on the icon, then "Report a Bug".
    func iconMenu(_ name: String) {
        XCUIDevice.shared.press(.home); sleep(2)
        let icon = home.icons["Opencycle"].firstMatch
        for _ in 0..<4 where !icon.isHittable { home.swipeLeft(); sleep(1) }
        guard icon.exists else { shot("no-icon"); return check(false, "\(name): no icon") }
        icon.press(forDuration: 1.6)
        let item = home.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Report a Bug'")).firstMatch, there = item.waitForExistence(timeout: 6)
        shot("\(name)-icon-menu"); check(there, "\(name): \"Report a Bug\" is in the menu of the icon"); guard there else { return }
        sleep(1); let start = Date(); item.tap(); sleep(3); if item.exists && item.isHittable { print("BUG the menu is still open: second tap"); item.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap() }; let open = web("What went wrong?").waitForExistence(timeout: 40)
        check(open, "\(name): the page opened after \(Int(Date().timeIntervalSince(start) * 1000)) ms"); sleep(1); shot("\(name)-report")
    }
    func write(_ text: String, _ name: String) {
        let box = app.webViews.textViews.firstMatch; guard box.waitForExistence(timeout: 8) else { return check(false, "no text field") }
        box.tap(); sleep(2); app.typeText(text); sleep(1)
        let keys = app.keyboards.firstMatch, send = web("Send Report"); shot("\(name)-keyboard")
        check(keys.exists, "\(name): the keyboard is open")
        check(send.exists && send.isHittable && (!keys.exists || send.frame.maxY <= keys.frame.minY + 1), "\(name): Send Report ends at \(Int(send.frame.maxY)), the keyboard starts at \(keys.exists ? Int(keys.frame.minY) : -1), the screen is \(Int(app.frame.width)) x \(Int(app.frame.height))")
    }

    func testBugButton() {
        // 1. From a closed app that never ran, before the sign-in.
        ask("/test/set?claimed=0&reply=ok&seed=0")
        iconMenu("closed"); also()
        write("I cannot sign in on this phone.", "closed")
        tap("Close"); check(web("Sign in with publik").waitForExistence(timeout: 8), "Close: the sign-in page is under it"); shot("sign-in")
        tap("Report a Bug"); check(web("I cannot sign in on this phone", begins: true).waitForExistence(timeout: 5), "the text is still there")

        let mail = app.webViews.textFields.firstMatch; mail.tap(); sleep(2); app.typeText("person@example.com"); sleep(1); shot("email-keyboard")
        check(app.keyboards.firstMatch.exists && mail.frame.maxY <= web("Send Report").frame.minY && mail.frame.minY > 0, "the email field is at \(mail.frame), Send Report at \(web("Send Report").frame), the keyboard starts at \(Int(app.keyboards.firstMatch.frame.minY))")
        // 2. Pictures, a failure, the limit, and a sent report.
        tap("Add Screenshot"); sleep(1); shot("picker-menu")
        let library = app.buttons["Photo Library"].firstMatch; if library.waitForExistence(timeout: 5) { library.tap() }; sleep(4)
        let photo = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo' OR label BEGINSWITH 'Screenshot'")).firstMatch
        if photo.waitForExistence(timeout: 12) { photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() } else { print("BUG", app.debugDescription.prefix(6000)) }
        sleep(1); shot("picker")
        for name in ["Add", "Done"] { let b = app.navigationBars.buttons[name].firstMatch, c = app.buttons[name].firstMatch; if b.exists && b.isHittable { b.tap(); break } else if c.exists && c.isHittable { c.tap(); break } }
        check(web("Screenshot 1").waitForExistence(timeout: 10), "the picture is on the page"); shot("with-picture")
        ask("/test/set?reply=down"); tap("Send Report"); check(web("The report was not sent", begins: true).waitForExistence(timeout: 12), "no connection: the sentence shows")
        check(web("I cannot sign in on this phone", begins: true).exists, "no connection: the text stays"); shot("failure")
        ask("/test/set?reply=limit"); tap("Send Report"); check(web("Too many reports from here", begins: true).waitForExistence(timeout: 12), "the limit: the sentence of the server shows")
        ask("/test/set?reply=ok"); tap("Send Report"); check(web("Report sent").waitForExistence(timeout: 12), "the report is sent"); shot("sent"); tap("Done")
        check(!web("Report sent").exists, "Done closes the page"); print("BUG SENT \(ask("/test/reports"))")

        // 3. The signed-in app, the setup, the main pages, and the icon menu while the app is open.
        app.terminate(); ask("/test/set?claimed=1"); app.activate(); check(web("Report a Bug").waitForExistence(timeout: 30), "the button is on the setup"); sleep(2); shot("setup")
        ask("/test/set?seed=1"); check(web("Open calendar").waitForExistence(timeout: 30), "Today is open")
        for tab in ["Today", "Learn", "Trends", "Settings"] { tap(tab); sleep(1); let b = web("Report a Bug"); check(b.exists && b.isHittable, "\(tab): the button is at \(b.frame)"); shot(tab.lowercased()) }
        iconMenu("open"); also()
        tap("Close"); check(web("Cycle tracking", begins: true).waitForExistence(timeout: 5), "the page Settings is still open under it: the app did not start again")
        tap("Report a Bug"); write("The second report, from Settings.", "open"); tap("Send Report"); check(web("Report sent").waitForExistence(timeout: 12), "the second report is sent"); tap("Done")
        print("BUG SENT \(ask("/test/reports"))")

        // 4. The icon menu when the app is closed and the person is signed in.
        app.terminate(); iconMenu("closed-signed-in"); tap("Close"); check(web("Open calendar").waitForExistence(timeout: 8), "under it: Today")
    }
}
