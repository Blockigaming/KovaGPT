import CoreGraphics
import Foundation
import XCTest

// Test-only source. The runner replaces this URL in an isolated temporary copy.
private let endpoint = URL(string: "__KOVA_INPUT_ENDPOINT__")!
private struct Command: Decodable {
    let operation: String
}

final class AppleInputUITests: XCTestCase {
    @MainActor func testSafari() async throws {
        continueAfterFailure = false
        #if os(macOS)
        let app = XCUIApplication(bundleIdentifier: "com.apple.Safari")
        #else
        let app = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        // Finish launching the browser before starting the command channel.
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30), "Safari did not start")
        #endif
        var reply = Data("ready".utf8)
        while true {
            var request = URLRequest(url: endpoint, timeoutInterval: 180)
            request.httpMethod = "POST"
            request.httpBody = reply
            request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
            let (bytes, response) = try await URLSession.shared.data(for: request)
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
            let command = try JSONDecoder().decode(Command.self, from: bytes)
            if command.operation == "stop" { return }
            reply = Data("ok".utf8)
            #if os(iOS)
            if command.operation == "activate" { app.activate() }
            #endif
            XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10), "Safari is not in front")
            let web = app.webViews.firstMatch
            XCTAssertTrue(web.waitForExistence(timeout: 10))
            switch command.operation {
            case "image":
                reply = web.screenshot().pngRepresentation
            case "skip", "compare":
                let control: XCUIElement
                if command.operation == "skip" {
                    control = web.links.matching(identifier: "Skip to content").firstMatch
                } else {
                    // Safari may expose summary as a disclosure or a button.
                    control = web.descendants(matching: .any)
                        .matching(identifier: "See all plan features").firstMatch
                }
                XCTAssertTrue(control.waitForExistence(timeout: 10), "Missing Safari control: " + command.operation)
                XCTAssertTrue(control.isHittable, "Obstructed Safari control: " + command.operation)
                let location = control.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                #if os(macOS)
                location.click()
                #else
                location.tap()
                #endif
            #if os(macOS)
            case "=", "-", "0":
                app.typeKey(command.operation, modifierFlags: .command)
            #else
            case "activate":
                XCTAssertTrue(web.isHittable, "Safari content is not in front")
            case "open":
                web.pinch(withScale: 2.5, velocity: 2.0)
            case "close":
                // Reverse the 2.5x gesture without pinching past the page
                // minimum into Safari's tab overview. JS verifies the reset.
                web.pinch(withScale: 1.0 / 2.5, velocity: -1.0)
            #endif
            default:
                XCTFail("Unrecognized Safari test action")
                return
            }
        }
    }
}
