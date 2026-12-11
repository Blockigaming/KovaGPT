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
