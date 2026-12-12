import Foundation

/// A recording has one monotonic deadline, including time spent muted.
/// Finishing is a one-way transition so timer ticks and user actions cannot
/// deliver the same native audio turn more than once.
struct KovaVoiceLifetime {
    static let maximumDuration: TimeInterval = 59
    static let completionTimeout: TimeInterval = 4

    let handsFree: Bool
    let deadline: TimeInterval
    private(set) var finishing = false

    init(startedAt: TimeInterval, handsFree: Bool) {
        self.handsFree = handsFree
        deadline = startedAt + Self.maximumDuration
    }

    func remaining(at now: TimeInterval) -> TimeInterval {
        max(0, min(Self.maximumDuration, deadline - now))
    }

    func canResume(at now: TimeInterval) -> Bool {
        !finishing && remaining(at: now) > 0
    }

    mutating func beginFinishing() -> Bool {
        guard !finishing else { return false }
        finishing = true
        return true
    }
}
