import AuthenticationServices
import UIKit

/// Credentials stay in the native request and same-origin HTTP exchange. They
/// are never persisted by the app or sent through the assistant conversation.
@MainActor
final class KovaAppleSignIn: NSObject, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding {
    private var controller: ASAuthorizationController?
    private weak var window: UIWindow?
    private var requestID: String?
    private var state: String?
    private var reply: ((Any?, String?) -> Void)?
    private var deadline: Task<Void, Never>?

    func start(id: String, nonce: String, challenge: String, window: UIWindow,
               reply: @escaping (Any?, String?) -> Void) {
        guard controller == nil else { reply(nil, "apple_sign_in_in_progress"); return }
        guard UUID(uuidString: id) != nil,
              nonce.range(of: "^[A-Za-z0-9_-]{43,128}$", options: .regularExpression) != nil,
              challenge.range(of: "^[A-Za-z0-9_-]{43,128}$", options: .regularExpression) != nil
        else { reply(nil, "apple_sign_in_invalid_request"); return }
        self.window = window
        self.requestID = id
        self.state = challenge
        self.reply = reply
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        // The server issued this nonce and stores its digest. Do not hash it a
        // second time: the returned identity token must contain this value.
        request.nonce = nonce
        request.state = challenge
        let authorization = ASAuthorizationController(authorizationRequests: [request])
        controller = authorization
        authorization.delegate = self
        authorization.presentationContextProvider = self
        deadline = Task { @MainActor [weak self] in
            do { try await Task.sleep(for: .seconds(120)) } catch { return }
            guard let self, self.requestID == id else { return }
            self.cancel(error: "apple_sign_in_timed_out")
        }
        authorization.performRequests()
    }

    func cancel(id: String? = nil, error: String? = nil) {
        if let id, id != requestID { return }
        let current = controller
        finish(error == nil ? ["status": "cancelled"] : nil, error: error)
        current?.cancel()
    }

    private func finish(_ value: Any?, error: String? = nil) {
        let completion = reply
        reply = nil
        controller = nil
        requestID = nil
        state = nil
        window = nil
        deadline?.cancel()
        deadline = nil
        completion?(value, error)
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        window ?? ASPresentationAnchor()
    }

    func authorizationController(controller: ASAuthorizationController,
                                 didCompleteWithAuthorization authorization: ASAuthorization) {
        guard controller === self.controller else { return }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              credential.state == state,
              let tokenData = credential.identityToken, tokenData.count <= 16_384,
              let token = String(data: tokenData, encoding: .utf8), !token.isEmpty,
              let codeData = credential.authorizationCode, codeData.count <= 4_096,
              let code = String(data: codeData, encoding: .utf8), !code.isEmpty
        else { finish(nil, error: "apple_sign_in_invalid_credential"); return }
        var result = ["status": "authorized", "identityToken": token, "authorizationCode": code]
        if let name = credential.fullName {
            let displayName = PersonNameComponentsFormatter.localizedString(from: name, style: .default)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !displayName.isEmpty { result["displayName"] = String(displayName.prefix(120)) }
        }
        finish(result)
    }

    func authorizationController(controller: ASAuthorizationController,
                                 didCompleteWithError error: Error) {
        guard controller === self.controller else { return }
        if (error as? ASAuthorizationError)?.code == .canceled {
            finish(["status": "cancelled"])
        } else {
            finish(nil, error: "apple_sign_in_failed")
        }
    }
}
