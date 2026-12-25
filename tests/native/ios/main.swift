import Foundation

let nativeAccountHandlers = KovaNativeBridgePolicy.accountHandlers(carPlay: false)
precondition(KovaNativeBridgePolicy.accountHandlers(carPlay: true).isEmpty)
#if KOVA_PERSONAL_DEVICE
precondition(KovaNativeBridgePolicy.personalDevice)
precondition(nativeAccountHandlers == ["kovaHostedOAuth"])
#else
precondition(!KovaNativeBridgePolicy.personalDevice)
precondition(Set(nativeAccountHandlers) == Set(["kovaAppleSignIn", "kovaHostedOAuth", "kovaNotifications", "kovaStoreKit"]))
#endif

for destination in KovaDestination.allCases {
    precondition(KovaDestination(shortcutURL: destination.shortcutURL) == destination)
    precondition(KovaDestination.isTrusted(destination.url))
}
precondition(KovaDestination.voice.url.absoluteString == "https://kovagpt.com/?native_voice=1")
for unsafe in [
    "http://kovagpt.com", "https://kovagpt.com:444", "https://someone@kovagpt.com",
    "https://kovagpt.com.evil.invalid", "https://kovagpt.com@evil.invalid", "file:///kovagpt.com"
] {
    precondition(!KovaDestination.isTrusted(URL(string: unsafe)))
}
for unsafe in [
    "kovagpt-native://open/voice?token=123", "kovagpt-native://open/voice#extra",
    "kovagpt-native://user@open/voice", "kovagpt-native://open:443/voice",
    "kovagpt-native://open/voice/extra", "kovagpt-native://open/%76oice",
    "kovagpt-native://open/not-a-destination"
] {
    precondition(KovaDestination(shortcutURL: URL(string: unsafe)!) == nil)
}

let data = try Data(contentsOf: URL(fileURLWithPath: "tests/native/ios/assistant-routes.json"))
let fixtures = try JSONDecoder().decode([String: [String]].self, from: data)
for path in fixtures["allow"] ?? [] {
    precondition(KovaDestination.isAssistantDestination(URL(string: "https://kovagpt.com" + path)), "Expected app route: " + path)
}
for path in fixtures["deny"] ?? [] {
    precondition(!KovaDestination.isAssistantDestination(URL(string: "https://kovagpt.com" + path)), "Expected website-only route: " + path)
}
precondition(!KovaDestination.isAssistantDestination(URL(string: "https://untrusted.example/projects")))

func recover(_ value: String, method: String? = "GET") -> URL {
    KovaDestination.recoveryURL(for: URL(string: value), method: method)
}
precondition(recover("https://kovagpt.com/images?private=value#fragment").absoluteString == "https://kovagpt.com/images")
precondition(recover("https://kovagpt.com/projects/example/chat/123?draft=secret").absoluteString == "https://kovagpt.com/projects/example/chat/123")
for unsafe in [
    "https://kovagpt.com/api/auth/google/exchange?handoff=one-use",
    "https://kovagpt.com/~oauth/callback?code=one-use",
    "https://kovagpt.com/share/private-token",
    "https://kovagpt.com/subscribe?plan=plus",
    "https://kovagpt.com/reset-password?token=secret",
    "https://kovagpt.com/api/private-files/private-token",
    "https://evil.invalid/images"
] {
    precondition(recover(unsafe) == KovaDestination.chat.url)
}
precondition(recover("https://kovagpt.com/projects/example", method: "POST") == KovaDestination.chat.url)
precondition(recover("https://kovagpt.com/images", method: nil) == KovaDestination.chat.url)
precondition(KovaDestination.recoveryURL(for: nil) == KovaDestination.chat.url)
for code in [NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorDataNotAllowed] {
    precondition(KovaNavigationIssue.from(NSError(domain: NSURLErrorDomain, code: code)) == .offline)
}
precondition(KovaNavigationIssue.from(NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled)) == nil)
precondition(KovaNavigationIssue.from(NSError(domain: "WebKitErrorDomain", code: 102)) == nil)
precondition(KovaNavigationIssue.from(NSError(domain: NSURLErrorDomain, code: NSURLErrorTimedOut)) == .unavailable)
for status in [500, 502, 503, 504, 599] {
    precondition(KovaNavigationIssue.fromHTTPStatus(status) == .unavailable)
}
for status in [200, 302, 401, 403, 404, 429] {
    precondition(KovaNavigationIssue.fromHTTPStatus(status) == nil)
}

var voice = KovaVoiceLifetime(startedAt: 100, handsFree: true)
precondition(voice.handsFree)
precondition(voice.remaining(at: 100) == 59)
precondition(voice.remaining(at: 90) == 59)
precondition(voice.remaining(at: 120) == 39)
precondition(voice.canResume(at: 158.5))
precondition(!voice.canResume(at: 159))
precondition(voice.remaining(at: 200) == 0)
precondition(voice.beginFinishing())
precondition(!voice.beginFinishing())
precondition(!voice.canResume(at: 101))
var dictation = KovaVoiceLifetime(startedAt: 500, handsFree: false)
precondition(!dictation.handsFree)
precondition(dictation.canResume(at: 558))
precondition(!dictation.canResume(at: 559))
precondition(dictation.beginFinishing())
precondition(!dictation.beginFinishing())
precondition(KovaVoiceLifetime.completionTimeout == 4)

// Debug selects one exact deployment; Release ignores even a malformed setting.
let productionOrigin = KovaChatDeployment.productionOrigin
let stagingOrigin = URL(string: "https://staging.kovagpt.com")!
let azureStagingHost = "ca-kovagpt-staging.example-123.eastus.azurecontainerapps.io"
precondition(KovaChatDeployment.selectOrigin(stagingHost: nil, debug: true) == productionOrigin)
precondition(KovaChatDeployment.selectOrigin(stagingHost: "", debug: true) == productionOrigin)
precondition(KovaChatDeployment.selectOrigin(stagingHost: "staging.kovagpt.com", debug: true) == stagingOrigin)
precondition(KovaChatDeployment.selectOrigin(stagingHost: azureStagingHost, debug: true)?.host == azureStagingHost)
precondition(KovaChatDeployment.isTrusted(stagingOrigin.appending(path: "images"), origin: stagingOrigin))
precondition(!KovaChatDeployment.isTrusted(productionOrigin, origin: stagingOrigin))
precondition(!KovaChatDeployment.isTrusted(stagingOrigin, origin: productionOrigin))
precondition(!KovaChatDeployment.isTrusted(productionOrigin, origin: nil))
for host in [
    "https://staging.kovagpt.com", "http://staging.kovagpt.com", "file:///staging.kovagpt.com",
    "kovagpt-native://staging.kovagpt.com", "staging.kovagpt.com:443", "staging.kovagpt.com:444",
    "staging.kovagpt.com@evil.invalid", "user@staging.kovagpt.com", "staging.kovagpt.com/path",
    "staging.kovagpt.com?query=1", "staging.kovagpt.com#fragment", "staging.kovagpt.com.",
    "staging.kovagpt.com.evil.invalid", "STAGING.kovagpt.com", " staging.kovagpt.com",
    "staging.kovagpt.com\n", "$(KOVA_CHAT_STAGING_HOST)", "kovagpt.com",
    "ca-kovagpt-production.example.eastus.azurecontainerapps.io", azureStagingHost + ".evil.invalid",
    azureStagingHost + "\n", azureStagingHost + ":443", "ca-kovagpt-staging..eastus.azurecontainerapps.io"
] {
    precondition(KovaChatDeployment.selectOrigin(stagingHost: host, debug: true) == nil, "Unsafe Debug host: " + host)
    precondition(KovaChatDeployment.selectOrigin(stagingHost: host, debug: false) == productionOrigin)
}
for unsafe in [
    "http://staging.kovagpt.com", "https://staging.kovagpt.com:444", "https://someone@staging.kovagpt.com",
    "https://staging.kovagpt.com.evil.invalid", "kovagpt-native://staging.kovagpt.com"
] {
    precondition(!KovaChatDeployment.isTrusted(URL(string: unsafe), origin: stagingOrigin))
}
#if DEBUG
precondition(KovaChatDeployment.configuredOrigin(stagingHost: "staging.kovagpt.com") == stagingOrigin)
precondition(KovaChatDeployment.configuredOrigin(stagingHost: "untrusted.invalid") == nil)
#else
precondition(KovaChatDeployment.configuredOrigin(stagingHost: "staging.kovagpt.com") == productionOrigin)
precondition(KovaChatDeployment.configuredOrigin(stagingHost: "untrusted.invalid") == productionOrigin)
#endif

let oauthID = "c187c92b-069b-47f2-a096-80c83d621916"
let oauthState = String(repeating: "a", count: 64)
let oauthCallback = KovaHostedOAuthRequest.callbackEndpoint + "?state=" + oauthState
let oauthChallenge = String(repeating: "B", count: 43)

func authorize(provider: String = "google", redirect: String = oauthCallback,
               changing: ((inout URLComponents) -> Void)? = nil) -> String {
    var url = URLComponents(string: KovaHostedOAuthRequest.authority + "/auth/v1/authorize")!
    url.queryItems = [
        URLQueryItem(name: "provider", value: provider),
        URLQueryItem(name: "redirect_to", value: redirect),
        URLQueryItem(name: "code_challenge", value: oauthChallenge),
        URLQueryItem(name: "code_challenge_method", value: "s256")
    ]
    changing?(&url)
    return url.string!
}

func oauthRequest(provider: String = "google", url: String? = nil,
                  callback: String = oauthCallback) -> KovaHostedOAuthRequest? {
    KovaHostedOAuthRequest(id: oauthID, provider: provider, url: url ?? authorize(provider: provider, redirect: callback), callbackURL: callback)
}

let oauth = oauthRequest()!
precondition(oauth.id == UUID(uuidString: oauthID))
precondition(oauth.url.absoluteString == authorize())
precondition(oauthRequest(provider: "github") != nil)
precondition(oauthRequest(provider: "apple") == nil)
precondition(KovaHostedOAuthRequest(id: "not-a-uuid", provider: "google", url: authorize(), callbackURL: oauthCallback) == nil)

let invalidAuthorizeURLs = [
    authorize { $0.scheme = "http" },
    authorize { $0.scheme = "kovagpt-native" },
    authorize { $0.host = "mfbycmbjygcfkrsuepxf.supabase.co.evil.invalid" },
    authorize { $0.host = "another-project.supabase.co" },
    authorize { $0.user = "someone" },
    authorize { $0.user = "someone"; $0.password = "secret" },
    authorize { $0.port = 443 },
    authorize { $0.port = 444 },
    authorize { $0.fragment = "access_token=unexpected" },
    authorize { $0.percentEncodedPath = "/auth/v1/%61uthorize" },
    authorize { $0.path = "/auth/v1/authorize/extra" },
    authorize(provider: "github"),
    authorize(redirect: oauthCallback + "b"),
    authorize { $0.queryItems?.append(URLQueryItem(name: "provider", value: "google")) },
    authorize { $0.queryItems?.append(URLQueryItem(name: "redirect_to", value: oauthCallback)) },
    authorize { $0.queryItems?.append(URLQueryItem(name: "scopes", value: "unexpected")) },
    authorize { $0.queryItems?.removeAll(where: { $0.name == "code_challenge" }) },
    authorize() + "\n"
]
for invalid in invalidAuthorizeURLs {
    precondition(oauthRequest(url: invalid) == nil, "Unsafe authorize URL: " + invalid)
}
for (key, value) in [
    ("code_challenge_method", "plain"), ("code_challenge_method", ""),
    ("code_challenge", ""), ("code_challenge", String(repeating: "B", count: 42)),
    ("code_challenge", oauthChallenge + "\n"), ("code_challenge", "+" + String(repeating: "B", count: 42))
] {
    let invalid = authorize { url in
        url.queryItems?.removeAll(where: { $0.name == key })
        url.queryItems?.append(URLQueryItem(name: key, value: value))
    }
    precondition(oauthRequest(url: invalid) == nil)
}

for invalid in [
    "https://oauth/callback?state=" + oauthState,
    "kovagpt-native://oauth:443/callback?state=" + oauthState,
    "kovagpt-native://user@oauth/callback?state=" + oauthState,
    "kovagpt-native://oauth.evil.invalid/callback?state=" + oauthState,
    "kovagpt-native://oauth/%63allback?state=" + oauthState,
    oauthCallback + "#fragment", oauthCallback + "&state=" + oauthState,
    oauthCallback + "&code=too-early", oauthCallback + "&sb_flow_id=unexpected",
    "kovagpt-native://oauth/callback", oauthCallback + "b", oauthCallback + "%0A",
    "kovagpt-native://oauth/callback?state=" + String(repeating: "A", count: 64)
] {
    precondition(oauthRequest(callback: invalid) == nil, "Unsafe base callback: " + invalid)
}

precondition(oauth.acceptsCallback(URL(string: oauthCallback + "&code=one-use-code")!))
precondition(oauth.acceptsCallback(URL(string: oauthCallback + "&code=one%2Buse%2Fcode")!))
precondition(oauth.acceptsCallback(URL(string: oauthCallback + "&code=" + String(repeating: "x", count: 4096))!))
precondition(oauth.acceptsCallback(URL(string: oauthCallback + "&error=access_denied")!))
precondition(oauth.acceptsCallback(URL(string: oauthCallback + "&error=access_denied&error_code=cancelled&error_description=User%20cancelled")!))
for invalid in [
    oauthCallback, oauthCallback + "&code=", oauthCallback + "&code=has%20space",
    oauthCallback + "&code=has%0Acontrol", oauthCallback + "&code=one&code=two",
    oauthCallback + "&code=one&error=access_denied", oauthCallback + "&code=one&error_code=unexpected",
    oauthCallback + "&code=one&error_description=unexpected", oauthCallback + "&code=one&state=" + oauthState,
    oauthCallback + "&code=one#access_token=secret", oauthCallback + "&access_token=unexpected",
    oauthCallback + "&code=one&refresh_token=unexpected", oauthCallback + "&error_code=alone",
    oauthCallback + "&error_description=alone", oauthCallback + "&error=", oauthCallback + "&error=access_denied&scope=unknown",
    oauthCallback + "&code=" + String(repeating: "x", count: 4097),
    oauthCallback + "&error=access_denied&error_description=" + String(repeating: "x", count: 4097),
    "kovagpt-native://oauth/callback?state=" + String(repeating: "b", count: 64) + "&code=one",
    "kovagpt-native://oauth:443/callback?state=" + oauthState + "&code=one",
    "kovagpt-native://user@oauth/callback?state=" + oauthState + "&code=one",
    "kovagpt-native://oauth.evil.invalid/callback?state=" + oauthState + "&code=one",
    "kovagpt-native://oauth/%63allback?state=" + oauthState + "&code=one",
    "https://oauth/callback?state=" + oauthState + "&code=one"
] {
    precondition(!oauth.acceptsCallback(URL(string: invalid)!), "Unsafe returned callback: " + invalid)
}

let oauthLifetime = KovaHostedOAuthLifetime(startedAt: 100)
precondition(oauthLifetime.isValid(at: 100))
precondition(oauthLifetime.isValid(at: 219.999))
precondition(!oauthLifetime.isValid(at: 220))
precondition(!oauthLifetime.isValid(at: 221))
precondition(!oauthLifetime.isValid(at: 99))
precondition(!oauthLifetime.isValid(at: .infinity))
precondition(!oauthLifetime.isValid(at: .nan))
