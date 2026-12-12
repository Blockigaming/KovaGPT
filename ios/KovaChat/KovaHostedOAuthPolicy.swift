import Foundation

/// Only the deployed hosted authority can start a native OAuth session. The
/// browser retains the PKCE verifier; native code returns a bound code URL only.
struct KovaHostedOAuthRequest {
    static let authority = "https://mfbycmbjygcfkrsuepxf.supabase.co"
    static let callbackEndpoint = "kovagpt-native://oauth/callback"

    let id: UUID
    let url: URL
    private let state: String

    init?(id: String, provider: String, url: String, callbackURL: String) {
        guard let requestID = UUID(uuidString: id), ["google", "github"].contains(provider),
              let callback = Self.callback(callbackURL),
              let callbackQuery = Self.query(callback, allowed: ["state"]),
              callbackQuery.count == 1, let state = callbackQuery["state"],
              state.utf8.count == 64,
              state.utf8.allSatisfy({ (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }),
              Self.isOpaque(url, maximum: 8192),
              url.hasPrefix(Self.authority + "/auth/v1/authorize?"),
              let authorize = URLComponents(string: url),
              authorize.scheme == "https", authorize.host == "mfbycmbjygcfkrsuepxf.supabase.co",
              authorize.port == nil, authorize.user == nil, authorize.password == nil,
              authorize.fragment == nil, authorize.percentEncodedPath == "/auth/v1/authorize",
              let query = Self.query(authorize, allowed: ["provider", "redirect_to", "code_challenge", "code_challenge_method"]),
              query.count == 4, query["provider"] == provider,
              query["redirect_to"] == callbackURL,
              query["code_challenge_method"]?.lowercased() == "s256",
              let challenge = query["code_challenge"],
              challenge.utf8.count == 43,
              challenge.utf8.allSatisfy({
                  (0x30...0x39).contains($0) || (0x41...0x5a).contains($0) ||
                      (0x61...0x7a).contains($0) || $0 == 0x2d || $0 == 0x5f
              }),
              let authorizeURL = authorize.url else { return nil }
        self.id = requestID
        self.url = authorizeURL
        self.state = state
    }

    func acceptsCallback(_ url: URL) -> Bool {
        guard let callback = Self.callback(url.absoluteString),
              let query = Self.query(callback, allowed: ["state", "code", "error", "error_code", "error_description"]),
              query["state"] == state else { return false }
        if let code = query["code"] {
            return query.count == 2 && Self.isOpaque(code, maximum: 4096)
        }
        guard let error = query["error"], Self.isOpaque(error, maximum: 256) else { return false }
        if let code = query["error_code"], !Self.isOpaque(code, maximum: 256) { return false }
        if let description = query["error_description"] {
            guard !description.isEmpty, description.utf8.count <= 4096,
                  description.utf8.allSatisfy({ (0x20...0x7e).contains($0) }) else { return false }
        }
        return true
    }

    private static func callback(_ raw: String) -> URLComponents? {
        guard isOpaque(raw, maximum: 8192), raw.hasPrefix(callbackEndpoint + "?"),
              let url = URLComponents(string: raw),
              url.scheme == "kovagpt-native", url.host == "oauth",
              url.percentEncodedPath == "/callback", url.port == nil,
              url.user == nil, url.password == nil, url.fragment == nil else { return nil }
        return url
    }

    private static func query(_ url: URLComponents, allowed: Set<String>) -> [String: String]? {
        guard let items = url.queryItems, !items.isEmpty else { return nil }
        var values = [String: String]()
        for item in items {
            guard allowed.contains(item.name), values[item.name] == nil,
                  let value = item.value else { return nil }
            values[item.name] = value
        }
        return values
    }

    private static func isOpaque(_ value: String, maximum: Int) -> Bool {
        !value.isEmpty && value.utf8.count <= maximum && value.utf8.allSatisfy({ (0x21...0x7e).contains($0) })
    }
}

struct KovaHostedOAuthLifetime {
    static let timeout: TimeInterval = 120
    let startedAt: TimeInterval

    func isValid(at time: TimeInterval) -> Bool {
        time >= startedAt && time - startedAt < Self.timeout
    }
}
