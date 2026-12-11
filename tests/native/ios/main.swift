import Foundation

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
