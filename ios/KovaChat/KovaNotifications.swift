import UIKit
import UserNotifications

/// Registration is requested only by the notification setting's explicit tap.
/// Tokens remain in memory until the web page sends them to its authenticated API.
@MainActor
final class KovaNotifications {
    static let shared = KovaNotifications()
    private var requestID: UUID?
    private var pending: ((Any?, String?) -> Void)?
    private var timeout: Task<Void, Never>?
    private var disabled = true

    func authorizationStatus(reply: @escaping (Any?, String?) -> Void) {
        Task { @MainActor in
            let settings = await UNUserNotificationCenter.current().notificationSettings()
            let status: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: status = "granted"
            case .denied: status = "denied"
            case .notDetermined: status = "not-determined"
            @unknown default: status = "unavailable"
            }
            reply(status, nil)
        }
    }

    func requestToken(reply: @escaping (Any?, String?) -> Void) {
        register(prompt: true, reply: reply)
    }

    func refreshToken(reply: @escaping (Any?, String?) -> Void) {
        register(prompt: false, reply: reply)
    }

    private func register(prompt: Bool, reply: @escaping (Any?, String?) -> Void) {
        guard pending == nil, UIApplication.shared.applicationState == .active else {
            reply(false, nil)
            return
        }
        let id = UUID()
        requestID = id
        pending = reply
        Task { @MainActor in
            do {
                let center = UNUserNotificationCenter.current()
                let allowed: Bool
                if prompt {
                    allowed = try await center.requestAuthorization(options: [.alert, .sound, .badge])
                } else {
                    let settings = await center.notificationSettings()
                    allowed = [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
                }
                guard requestID == id else { return }
                guard allowed, UIApplication.shared.applicationState != .background else {
                    finish(false)
                    return
                }
                timeout = Task { @MainActor [weak self] in
                    do { try await Task.sleep(for: .seconds(12)) } catch { return }
                    guard let self, self.requestID == id else { return }
                    self.finish(false)
                }
                disabled = false
                UIApplication.shared.registerForRemoteNotifications()
            } catch {
                guard requestID == id else { return }
                finish(false)
            }
        }
    }

    func registered(_ deviceToken: Data) {
        guard pending != nil else {
            // A late callback cannot restore delivery after logout. An idle
            // rotation for an enabled device is refreshed by the authenticated
            // page on the next foreground event, without prompting again.
            if disabled { UIApplication.shared.unregisterForRemoteNotifications() }
            return
        }
        guard (16...256).contains(deviceToken.count) else {
            finish(false)
            return
        }
        finish(deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func registrationFailed() { finish(false) }

    func disable() {
        disabled = true
        finish(false)
        UIApplication.shared.unregisterForRemoteNotifications()
        let center = UNUserNotificationCenter.current()
        center.removeAllDeliveredNotifications()
        center.removeAllPendingNotificationRequests()
        UIApplication.shared.applicationIconBadgeNumber = 0
    }

    private func finish(_ value: Any) {
        let reply = pending
        pending = nil
        requestID = nil
        timeout?.cancel()
        timeout = nil
        reply?(value, nil)
    }
}

@MainActor
final class KovaNotificationDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        KovaNotifications.shared.registered(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        KovaNotifications.shared.registrationFailed()
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                           didReceive response: UNNotificationResponse,
                                           withCompletionHandler completionHandler: @escaping () -> Void) {
        let isTask = response.notification.request.content.userInfo["kind"] as? String == "scheduled_task_completed"
        Task { @MainActor in
            // Payloads cannot choose arbitrary URLs, accounts or private task IDs.
            if isTask { KovaLaunch.shared.open(.tasks) }
            completionHandler()
        }
    }
}
