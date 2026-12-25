import CoreGraphics
import Foundation
import XCTest

// Test-only source. The runner replaces this URL in an isolated temporary copy.
private let endpoint = URL(string: "__KOVA_INPUT_ENDPOINT__")!
private struct Command: Decodable {
    let operation: String
    let x, y, width, height: Double?
}

final class AppleInputUITests: XCTestCase {
    @MainActor func testSafari() async throws {
        continueAfterFailure = false
        #if os(macOS)
        let app = XCUIApplication(bundleIdentifier: "com.apple.Safari")
        #else
        let app = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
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
            XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10), "Safari is not in front")
            let web = app.webViews.firstMatch
            XCTAssertTrue(web.waitForExistence(timeout: 10))
            switch command.operation {
            case "image":
                reply = web.screenshot().pngRepresentation
            case "tap":
                let width = try XCTUnwrap(command.width)
                let height = try XCTUnwrap(command.height)
                let x = try XCTUnwrap(command.x)
                let y = try XCTUnwrap(command.y)
                let location = web.coordinate(withNormalizedOffset: .zero)
                    .withOffset(CGVector(dx: CGFloat(x / width) * web.frame.width,
                                         dy: CGFloat(y / height) * web.frame.height))
                #if os(macOS)
                location.click()
                #else
                location.tap()
                #endif
            #if os(macOS)
            case "=", "-", "0":
                app.typeKey(command.operation, modifierFlags: .command)
            #else
            case "open":
                web.pinch(withScale: 2.5, velocity: 2.0)
            case "close":
                web.pinch(withScale: 0.2, velocity: -1.0)
            #endif
            default:
                XCTFail("Unrecognized Safari test action")
                return
            }
        }
    }
}
