import Foundation

enum KovaDestination: String, CaseIterable {
    case chat, voice, images, tasks

    static let origin = URL(string: "https://kovagpt.com")!

    var url: URL {
        switch self {
        case .chat: Self.origin.appending(path: "/")
        case .voice: URL(string: "https://kovagpt.com/?native_voice=1")!
        case .images: Self.origin.appending(path: "images")
        case .tasks: Self.origin.appending(path: "scheduled-tasks")
        }
    }

    var shortcutURL: URL { URL(string: "kovagpt-native://open/\(rawValue)")! }

    init?(shortcutURL: URL) {
        guard shortcutURL.scheme == "kovagpt-native", shortcutURL.host == "open",
              shortcutURL.port == nil, shortcutURL.user == nil, shortcutURL.password == nil,
              shortcutURL.query == nil, shortcutURL.fragment == nil,
              let path = URLComponents(url: shortcutURL, resolvingAgainstBaseURL: false)?.percentEncodedPath,
              let destination = Self.allCases.first(where: { path == "/" + $0.rawValue }) else { return nil }
        self = destination
    }

    /// Presentation policy, not authorization. Unknown pages stay on the web.
    static func isAssistantDestination(_ url: URL?) -> Bool {
        guard isTrusted(url), let url else { return false }
        let path = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let exact: Set<String> = [
            "",
            "apps",
            "audit-log",
            "auth",
            "brain",
            "contact-support",
            "context-packs",
            "discovery",
            "files",
            "finances",
            "goals",
            "help",
            "images",
            "inbox",
            "knowledge-graph",
            "kovas",
            "library",
            "login",
            "maps",
            "memory",
            "notifications",
            "omega",
            "organization",
            "privacy",
            "projects",
            "prompt-studio",
            "reset-password",
            "scheduled-tasks",
            "share-inbox",
            "signup",
            "sites",
            "study",
            "summary",
            "refund",
            "terms",
            "trusted-contacts",
            "work",
            "write",
            "oauth/consent",
            "~oauth/callback",
            "policies/privacy-policy",
            "policies/terms-of-use"
        ]
        if exact.contains(path) { return true }
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        guard !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }) else { return false }
        if parts.first == "help" { return parts.count >= 2 }
        if parts.first == "projects" {
            return parts.count == 2 || (parts.count == 4 && parts[2] == "chat")
        }
        if parts.first == "settings" || parts.first == "share" { return parts.count == 2 }
        if parts.first == "api", parts.count >= 3 {
            return ["auth", "private-files", "project-files", "v1"].contains(String(parts[1]))
        }
        return false
    }

    /// Recovery always creates a new GET, never replays a form, auth exchange or shared token.
    static func recoveryURL(for url: URL?, method: String? = "GET") -> URL {
        guard method == "GET", isAssistantDestination(url), let url,
              var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return chat.url
        }
        let path = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let safePages: Set<String> = [
            "", "apps", "brain", "context-packs", "discovery", "files", "goals",
            "help", "images", "inbox", "knowledge-graph", "kovas", "library",
            "maps", "memory", "notifications", "omega", "privacy", "projects",
            "prompt-studio", "refund", "scheduled-tasks", "sites", "study",
            "summary", "terms", "work", "write", "contact-support"
        ]
        let project = path.hasPrefix("projects/")
        guard safePages.contains(path) || project else { return chat.url }
        components.query = nil
        components.fragment = nil
        return components.url ?? chat.url
    }

    static func isTrusted(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "https" && url.host == "kovagpt.com" &&
            url.user == nil && url.password == nil && (url.port == nil || url.port == 443)
    }
}

enum KovaNavigationIssue: Equatable {
    case offline, unavailable, interrupted

    var title: String {
        switch self {
        case .offline: "You're offline"
        case .unavailable: "Couldn't open KovaGPT"
        case .interrupted: "KovaGPT was interrupted"
        }
    }

    var message: String {
        switch self {
        case .offline: "Check your Wi-Fi or cellular connection, then try again."
        case .unavailable: "KovaGPT couldn't load this page. Try again or sign in again if needed."
        case .interrupted: "The app's page stopped responding. Reopen it to continue."
        }
    }

    static func from(_ error: NSError) -> Self? {
        if error.domain == NSURLErrorDomain {
            switch error.code {
            case NSURLErrorCancelled: return nil
            case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost,
                 NSURLErrorDataNotAllowed: return .offline
            default: return .unavailable
            }
        }
        // WebKit reports policy-driven cancellations as frame-load interruption.
        if error.domain == "WebKitErrorDomain" && error.code == 102 { return nil }
        return .unavailable
    }

    static func fromHTTPStatus(_ status: Int) -> Self? {
        (500...599).contains(status) ? .unavailable : nil
    }
}

enum KovaNavigationState: Equatable {
    case loading, ready, failed(KovaNavigationIssue)
}
