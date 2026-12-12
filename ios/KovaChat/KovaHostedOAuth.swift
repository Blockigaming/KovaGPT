import AuthenticationServices
import UIKit

@MainActor
final class KovaHostedOAuth: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    private weak var window: UIWindow?
    private var request: KovaHostedOAuthRequest?
    private var operationID: UUID?
    private var lifetime: KovaHostedOAuthLifetime?
    private var pendingCallback: URL?
    private var reply: ((Any?, String?) -> Void)?
    private var deadline: Task<Void, Never>?

    func start(_ request: KovaHostedOAuthRequest, window: UIWindow,
               reply: @escaping (Any?, String?) -> Void) {
        guard self.reply == nil else { reply(nil, "hosted_oauth_in_progress"); return }
        guard UIApplication.shared.applicationState == .active,
              window.windowScene?.activationState == .foregroundActive, !window.isHidden
        else { reply(nil, "hosted_oauth_unavailable"); return }
        let operation = UUID()
        self.window = window
        self.request = request
        self.operationID = operation
        self.lifetime = KovaHostedOAuthLifetime(startedAt: ProcessInfo.processInfo.systemUptime)
        self.reply = reply
        let authentication = ASWebAuthenticationSession(url: request.url, callbackURLScheme: "kovagpt-native") {
            [weak self] callback, error in
            Task { @MainActor in
                guard let self, self.operationID == operation else { return }
                if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    self.finish(["status": "cancelled"])
                    return
                }
                guard error == nil, let callback, self.request?.acceptsCallback(callback) == true else {
                    self.finish(nil, error: "hosted_oauth_invalid_callback")
                    return
                }
                self.pendingCallback = callback
                self.resumeIfActive()
            }
        }
        authentication.presentationContextProvider = self
        authentication.prefersEphemeralWebBrowserSession = true
        session = authentication
        deadline = Task { @MainActor [weak self] in
            do { try await Task.sleep(for: .seconds(KovaHostedOAuthLifetime.timeout)) } catch { return }
            guard let self, self.operationID == operation else { return }
            self.cancel(error: "hosted_oauth_timed_out")
        }
        if !authentication.start() { cancel(error: "hosted_oauth_unavailable") }
    }

    /// The authentication sheet may complete before UIKit activates its window.
    /// Retain only the validated callback until then, under the original deadline.
    func resumeIfActive() {
        guard let callback = pendingCallback else { return }
        guard lifetime?.isValid(at: ProcessInfo.processInfo.systemUptime) == true else {
            cancel(error: "hosted_oauth_timed_out")
            return
        }
        guard let window, !window.isHidden else {
            cancel(error: "hosted_oauth_context_changed")
            return
        }
        guard UIApplication.shared.applicationState == .active,
              window.windowScene?.activationState == .foregroundActive else { return }
        finish(["status": "authorized", "callbackURL": callback.absoluteString])
    }

    func cancel(id: String? = nil, error: String? = nil) {
        if let id, UUID(uuidString: id) != request?.id { return }
        let current = session
        finish(error == nil ? ["status": "cancelled"] : nil, error: error)
        current?.cancel()
    }

    private func finish(_ value: Any?, error: String? = nil) {
        let completion = reply
        reply = nil
        request = nil
        operationID = nil
        lifetime = nil
        pendingCallback = nil
        window = nil
        session = nil
        deadline?.cancel()
        deadline = nil
        completion?(value, error)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window ?? ASPresentationAnchor()
    }
}
