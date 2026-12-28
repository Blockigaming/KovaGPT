import AuthenticationServices
import CarPlay
import AVFoundation
import SwiftUI
import WebKit

struct KovaChatWebView: UIViewRepresentable {
    let request: KovaLaunch.Request
    let unlocked: Bool
    let retryID: UUID?
    let changeLock: () -> Void
    let reportNavigation: (KovaNavigationState) -> Void

    func makeCoordinator() -> Coordinator {
        let coordinator = Coordinator(changeLock: changeLock)
        coordinator.reportNavigation = reportNavigation
        return coordinator
    }

    func makeUIView(context: Context) -> WKWebView { Self.makeWebView(coordinator: context.coordinator) }

    static func makeWebView(coordinator: Coordinator) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.applicationNameForUserAgent = coordinator.carPlay
            ? "KovaGPTNative/CarPlay KovaGPTApp/1.0" : "KovaGPTNative/iOS KovaGPTApp/1.0"
        configuration.userContentController.add(coordinator, name: "kovaNative")
        configuration.userContentController.addScriptMessageHandler(
            coordinator, contentWorld: .page, name: "kovaReadAloud"
        )
        configuration.userContentController.addScriptMessageHandler(
            coordinator, contentWorld: .page, name: "kovaDictation"
        )
        if !coordinator.carPlay {
            for name in ["kovaAppleSignIn", "kovaHostedOAuth", "kovaNotifications", "kovaStoreKit", "kovaEdge"] {
                configuration.userContentController.addScriptMessageHandler(
                    coordinator, contentWorld: .page, name: name
                )
            }
        }
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: configuration)
        web.navigationDelegate = coordinator
        web.uiDelegate = coordinator
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        coordinator.web = web
        coordinator.storeKit.onTransaction = { [weak coordinator] value in
            guard let coordinator, coordinator.unlocked, let web = coordinator.web,
                  KovaDestination.isTrusted(web.url) else { return }
            web.callAsyncJavaScript(
                "if (location.origin === origin) window.dispatchEvent(new CustomEvent('kova-native-transaction', {detail: value}));",
                arguments: ["value": value, "origin": KovaDestination.origin.absoluteString], in: nil, in: .page
            )
        }
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        let coordinator = context.coordinator
        let wasUnlocked = coordinator.unlocked
        coordinator.changeLock = changeLock
        coordinator.reportNavigation = reportNavigation
        if !unlocked && coordinator.unlocked {
            coordinator.appleSignIn.cancel()
            coordinator.resetHostedOAuth()
            coordinator.resetStoreKit()
            coordinator.cancelDictation()
            coordinator.endBackgroundReply()
            coordinator.stopReading(notifyPage: true)
            coordinator.signal("kova-native-audio-interruption")
        }
        coordinator.unlocked = unlocked
        guard unlocked else { return }
        if !wasUnlocked && coordinator.isPageReady {
            coordinator.signal("kova-native-foreground")
        }
        if coordinator.request != request.id {
            coordinator.request = request.id
            coordinator.retryID = retryID
            if request.destination == .voice, coordinator.isPageReady,
               KovaDestination.isTrusted(web.url), web.url?.path == "/" {
                coordinator.signal("kova-native-open-voice")
            } else {
                coordinator.openPage(request.exchangeURL ?? request.destination.url, in: web)
            }
        } else if coordinator.retryID != retryID {
            coordinator.retryID = retryID
            coordinator.retryPage(in: web)
        }
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaEdge", contentWorld: .page)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaNative")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaReadAloud", contentWorld: .page)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaDictation", contentWorld: .page)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaAppleSignIn", contentWorld: .page)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaHostedOAuth", contentWorld: .page)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaNotifications", contentWorld: .page)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "kovaStoreKit", contentWorld: .page)
        coordinator.stop()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler,
        WKScriptMessageHandlerWithReply, AVAudioPlayerDelegate, AVAudioRecorderDelegate, ASWebAuthenticationPresentationContextProviding {
        var request: UUID?
        var retryID: UUID?
        var reportNavigation: ((KovaNavigationState) -> Void)?
        private var navigationState: KovaNavigationState = .loading
        private var activeNavigation: WKNavigation?
        private var recoveryURL = KovaDestination.chat.url
        var isPageReady: Bool { navigationState == .ready }
        var unlocked = false
        var carPlay = false
        var onCarPlayState: ((String) -> Void)?
        var changeLock: () -> Void
        weak var web: WKWebView?
        private var textSizeObserver: NSObjectProtocol?
        private var audioObservers: [NSObjectProtocol] = []
        private var dictation: AVAudioRecorder?
        private var dictationID: String?
        private var dictationTimer: Timer?
        private var dictationLifetime: KovaVoiceLifetime?
        private var dictationCompletionWatchdog: Task<Void, Never>?
        private var speechBegan: TimeInterval?
        private var lastSpeech: TimeInterval?
        private var heardSpeech = false
        private var dictationMuted = false
        private var reader: AVAudioPlayer?
        private var readingID: String?
        private var readingAllowsContinuation = false
        private var continuationDeadline: TimeInterval = 0
        private var recordedReplyID: String?
        private var backgroundReply: UIBackgroundTaskIdentifier = .invalid
        private var backgroundReplyID: String?
        private var googleSession: ASWebAuthenticationSession?
        private var googleSessionID: UUID?
        let appleSignIn = KovaAppleSignIn()
        let hostedOAuth = KovaHostedOAuth()
        private var hostedOAuthGeneration = UUID()
        let storeKit = KovaStoreKit()
        private var storeKitGeneration = UUID()

        init(changeLock: @escaping () -> Void) {
            self.changeLock = changeLock
            super.init()
            let center = NotificationCenter.default
            textSizeObserver = center.addObserver(
                forName: UIContentSizeCategory.didChangeNotification, object: nil, queue: .main
            ) { [weak self] _ in
                Task { @MainActor in self?.applyDynamicType() }
            }
            audioObservers.append(center.addObserver(
                forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
            ) { [weak self] notification in
                guard notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ==
                    AVAudioSession.InterruptionType.began.rawValue else { return }
                Task { @MainActor in
                    self?.interruptAudio()
                }
            })
            audioObservers.append(center.addObserver(
                forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
            ) { [weak self] notification in
                guard notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ==
                    AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue else { return }
                Task { @MainActor in
                    self?.interruptAudio()
                }
            })
            audioObservers.append(center.addObserver(
                forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main
            ) { [weak self] _ in
                Task { @MainActor in self?.interruptAudio() }
            })
            audioObservers.append(center.addObserver(
                forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
            ) { [weak self] _ in
                Task { @MainActor in
                    guard let self, !self.carPlay else { return }
                    if UserDefaults.standard.bool(forKey: "kova.device-lock") {
                        self.resetHostedOAuth()
                    }
                    if UserDefaults.standard.bool(forKey: "kova.device-lock") ||
                        (self.dictationID != nil && self.dictationLifetime?.handsFree != true) {
                        self.interruptAudio()
                    }
                    self.signal("kova-native-background")
                }
            })
            audioObservers.append(center.addObserver(
                forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { [weak self] _ in
                Task { @MainActor in
                    guard let self, !self.carPlay else { return }
                    self.hostedOAuth.resumeIfActive()
                    self.signal("kova-native-foreground")
                }
            })
            audioObservers.append(center.addObserver(
                forName: UIScene.didActivateNotification, object: nil, queue: .main
            ) { [weak self] _ in
                Task { @MainActor in self?.hostedOAuth.resumeIfActive() }
            })
        }

        private func interruptAudio() {
            cancelDictation()
            endBackgroundReply()
            stopReading(notifyPage: true)
            signal("kova-native-audio-interruption")
            onCarPlayState?("ended")
        }

        func stop() {
            appleSignIn.cancel()
            resetHostedOAuth()
            resetStoreKit()
            if let textSizeObserver { NotificationCenter.default.removeObserver(textSizeObserver) }
            textSizeObserver = nil
            googleSessionID = nil
            googleSession?.cancel()
            googleSession = nil
            cancelDictation()
            endBackgroundReply()
            stopReading()
            for observer in audioObservers { NotificationCenter.default.removeObserver(observer) }
            audioObservers.removeAll()
        }

        func resetStoreKit() {
            storeKitGeneration = UUID()
            storeKit.reset()
        }

        func resetHostedOAuth() {
            hostedOAuthGeneration = UUID()
            hostedOAuth.cancel(error: "hosted_oauth_context_changed")
        }

        func endBackgroundReply() {
            let task = backgroundReply
            backgroundReply = .invalid
            backgroundReplyID = nil
            recordedReplyID = nil
            continuationDeadline = 0
            if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
        }

        @discardableResult
        private func beginBackgroundReply(_ id: String, completingNativeRecording: Bool = false) -> Bool {
            guard (completingNativeRecording || UIApplication.shared.applicationState == .active),
                  UUID(uuidString: id) != nil else { return false }
            endBackgroundReply()
            let task = UIApplication.shared.beginBackgroundTask(withName: "Kova voice reply") {
                [weak self] in
                Task { @MainActor in
                    guard let self, self.backgroundReplyID == id else { return }
                    self.endBackgroundReply()
                    self.signal("kova-native-audio-interruption")
                    self.onCarPlayState?("ended")
                }
            }
            guard task != .invalid else { return false }
            backgroundReply = task
            backgroundReplyID = id
            if completingNativeRecording { recordedReplyID = id }
            return true
        }

        func signal(_ event: String) {
            guard let web, KovaDestination.isTrusted(web.url) else { return }
            web.callAsyncJavaScript(
                "if (location.origin === origin) window.dispatchEvent(new Event(name));",
                arguments: ["name": event, "origin": KovaDestination.origin.absoluteString], in: nil, in: .page
            )
        }

        func stopReading(notifyPage: Bool = false) {
            guard let current = reader else { return }
            let id = readingID
            readingID = nil
            readingAllowsContinuation = false
            reader = nil
            current.delegate = nil
            current.stop()
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            if notifyPage, let id { readingFinished(id, success: false) }
        }

        private func readingFinished(_ id: String, success: Bool) {
            guard let web, KovaDestination.isTrusted(web.url) else { return }
            web.callAsyncJavaScript(
                """
                if (location.origin === origin) {
                    window.dispatchEvent(new CustomEvent('kova-native-read-aloud', { detail: {id, success} }));
                }
                """,
                arguments: ["id": id, "success": success, "origin": KovaDestination.origin.absoluteString], in: nil, in: .page
            )
        }

        nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
            completeReading(ObjectIdentifier(player), success: flag)
        }

        nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
            completeReading(ObjectIdentifier(player), success: false)
        }

        private nonisolated func completeReading(_ playerID: ObjectIdentifier, success: Bool) {
            Task { @MainActor in
                guard let reader, ObjectIdentifier(reader) == playerID, let readingID else { return }
                let shouldContinue = success && readingAllowsContinuation &&
                    UIApplication.shared.applicationState == .background && unlocked
                if shouldContinue && beginBackgroundReply(readingID, completingNativeRecording: true) {
                    continuationDeadline = ProcessInfo.processInfo.systemUptime + 3
                }
                stopReading()
                readingFinished(readingID, success: success)
            }
        }

        private func applyDynamicType() {
            guard let web, KovaDestination.isTrusted(web.url) else { return }
            let size = UIFontMetrics(forTextStyle: .body).scaledValue(for: 16)
            web.callAsyncJavaScript(
                """
                if (location.origin === origin) {
                    document.documentElement.style.setProperty('--kova-native-font-size', size + 'px');
                }
                """,
                arguments: ["size": Double(size), "origin": KovaDestination.origin.absoluteString], in: nil, in: .page
            )
        }

        private func report(_ state: KovaNavigationState) {
            navigationState = state
            if !carPlay { reportNavigation?(state) }
        }

        func openPage(_ url: URL, in web: WKWebView) {
            guard KovaDestination.isAssistantDestination(url) else {
                Task { @MainActor [weak self] in self?.report(.failed(.unavailable)) }
                return
            }
            recoveryURL = KovaDestination.recoveryURL(for: url)
            activeNavigation = nil
            if web.load(URLRequest(url: url)) == nil {
                Task { @MainActor [weak self] in self?.report(.failed(.unavailable)) }
            }
        }

        func retryPage(in web: WKWebView) {
            guard unlocked, !carPlay else { return }
            // A fresh GET deliberately discards any one-time auth or form payload.
            openPage(recoveryURL, in: web)
        }

        func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
            applyDynamicType()
            guard let navigation, navigation === activeNavigation else { return }
            activeNavigation = nil
            report(.ready)
        }

        func webView(_ web: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            appleSignIn.cancel()
            resetHostedOAuth()
            activeNavigation = navigation
            if !isPageReady { report(.loading) }
            cancelDictation()
            endBackgroundReply()
            stopReading()
        }

        func webView(_ web: WKWebView, didCommit navigation: WKNavigation!) {
            resetHostedOAuth()
            // A cancelled provisional navigation preserves the old document and
            // its billing state. Invalidate it only when a new document commits.
            resetStoreKit()
        }

        private func navigationFailed(_ navigation: WKNavigation?, error: Error) {
            guard let navigation, navigation === activeNavigation else { return }
            activeNavigation = nil
            guard let issue = KovaNavigationIssue.from(error as NSError) else { return }
            report(.failed(issue))
        }

        func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            navigationFailed(navigation, error: error)
        }

        func webView(_ web: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            navigationFailed(navigation, error: error)
        }

        func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
            appleSignIn.cancel()
            resetHostedOAuth()
            resetStoreKit()
            activeNavigation = nil
            cancelDictation()
            endBackgroundReply()
            stopReading()
            report(.failed(.interrupted))
        }

        func cancelDictation() {
            dictationID = nil
            dictationTimer?.invalidate()
            dictationTimer = nil
            dictationLifetime = nil
            dictationCompletionWatchdog?.cancel()
            dictationCompletionWatchdog = nil
            speechBegan = nil
            lastSpeech = nil
            heardSpeech = false
            dictationMuted = false
            guard let recorder = dictation else { return }
            dictation = nil
            recorder.delegate = nil
            recorder.stop()
            try? FileManager.default.removeItem(at: recorder.url)
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }

        private func startDictation(_ id: String, handsFree: Bool, reply: @escaping (Any?, String?) -> Void) {
            guard unlocked, dictationID == nil else { reply(false, nil); return }
            if carPlay || UIApplication.shared.applicationState == .background {
                guard handsFree,
                      (carPlay || ProcessInfo.processInfo.systemUptime < continuationDeadline),
                      (!carPlay || !UserDefaults.standard.bool(forKey: "kova.device-lock")),
                      AVAudioApplication.shared.recordPermission == .granted else {
                    reply(false, nil)
                    return
                }
                continuationDeadline = 0
                dictationID = id
                let started = startRecorder(id, handsFree: true)
                endBackgroundReply()
                reply(started, nil)
                return
            }
            guard UIApplication.shared.applicationState == .active else { reply(false, nil); return }
            dictationID = id
            AVAudioApplication.requestRecordPermission { [weak self] granted in
                Task { @MainActor in
                    guard let self, self.dictationID == id else { reply(false, nil); return }
                    guard granted, self.unlocked, UIApplication.shared.applicationState == .active else {
                        self.cancelDictation()
                        reply(false, nil)
                        return
                    }
                    reply(self.startRecorder(id, handsFree: handsFree), nil)
                }
            }
        }

        private func startRecorder(_ id: String, handsFree: Bool) -> Bool {
            stopReading(notifyPage: true)
            let audio = AVAudioSession.sharedInstance()
            let url = FileManager.default.temporaryDirectory
                .appendingPathComponent(UUID().uuidString).appendingPathExtension("wav")
            do {
                try audio.setCategory(.playAndRecord, mode: handsFree ? .voiceChat : .default, options: .defaultToSpeaker)
                try audio.setActive(true)
                let recorder = try AVAudioRecorder(url: url, settings: [
                    AVFormatIDKey: kAudioFormatLinearPCM,
                    AVSampleRateKey: 16000,
                    AVNumberOfChannelsKey: 1,
                    AVLinearPCMBitDepthKey: 16,
                    AVLinearPCMIsBigEndianKey: false,
                    AVLinearPCMIsFloatKey: false
                ])
                dictation = recorder
                recorder.delegate = self
                let lifetime = KovaVoiceLifetime(
                    startedAt: ProcessInfo.processInfo.systemUptime, handsFree: handsFree
                )
                dictationLifetime = lifetime
                guard recorder.record(forDuration: KovaVoiceLifetime.maximumDuration) else {
                    cancelDictation()
                    return false
                }
                recorder.isMeteringEnabled = handsFree
                startVoiceMeter(id)
                onCarPlayState?("listening")
                return true
            } catch {
                cancelDictation()
                try? FileManager.default.removeItem(at: url)
                try? audio.setActive(false, options: .notifyOthersOnDeactivation)
                return false
            }
        }

        private func startVoiceMeter(_ id: String) {
            let timer = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.checkVoiceMeter(id) }
            }
            dictationTimer = timer
            RunLoop.main.add(timer, forMode: .common)
        }

        private func checkVoiceMeter(_ id: String) {
            guard dictationID == id, let recorder = dictation,
                  let lifetime = dictationLifetime, !lifetime.finishing else { return }
            let now = ProcessInfo.processInfo.systemUptime
            if lifetime.remaining(at: now) == 0 {
                _ = finishDictation(id)
                return
            }
            guard lifetime.handsFree, recorder.isRecording, !dictationMuted else { return }
            recorder.updateMeters()
            if recorder.averagePower(forChannel: 0) >= -35 {
                if speechBegan == nil { speechBegan = now }
                lastSpeech = now
                if let speechBegan, now - speechBegan >= 0.18 { heardSpeech = true }
            } else if !heardSpeech {
                speechBegan = nil
            } else if let lastSpeech, now - lastSpeech >= 1.15 {
                _ = finishDictation(id)
            }
        }

        private func finishDictation(_ id: String) -> Bool {
            guard unlocked, id == dictationID, let recorder = dictation,
                  var lifetime = dictationLifetime else { return false }
            // Manual Finish may arrive during an automatic stop; acknowledge it
            // without stopping the same recorder or emitting a second result.
            guard lifetime.beginFinishing() else { return true }
            dictationLifetime = lifetime
            dictationTimer?.invalidate()
            let recorderID = ObjectIdentifier(recorder)
            dictationCompletionWatchdog = Task { @MainActor [weak self] in
                do {
                    try await Task.sleep(for: .seconds(KovaVoiceLifetime.completionTimeout))
                } catch { return }
                self?.completeDictation(recorderID, success: false)
            }
            recorder.stop()
            return true
        }

        nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
            let recorderID = ObjectIdentifier(recorder)
            Task { @MainActor in self.completeDictation(recorderID, success: flag) }
        }

        nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
            let recorderID = ObjectIdentifier(recorder)
            Task { @MainActor in self.completeDictation(recorderID, success: false) }
        }

        private func completeDictation(_ recorderID: ObjectIdentifier, success: Bool) {
            guard let current = dictation, ObjectIdentifier(current) == recorderID,
                  let id = dictationID else { return }
            let file = success ? try? Data(contentsOf: current.url) : nil
            let audio = file.flatMap {
                !$0.isEmpty && $0.count <= 2 * 1024 * 1024 ? $0.base64EncodedString() : nil
            } ?? ""
            let backgroundProcessing = !audio.isEmpty && dictationLifetime?.handsFree == true &&
                beginBackgroundReply(id, completingNativeRecording: true)
            cancelDictation()
            guard let web, unlocked, KovaDestination.isTrusted(web.url) else {
                if backgroundProcessing { endBackgroundReply() }
                return
            }
            web.callAsyncJavaScript(
                """
                if (location.origin === origin) {
                    window.dispatchEvent(new CustomEvent('kova-native-dictation', { detail: {id, audio, backgroundProcessing} }));
                }
                """,
                arguments: ["id": id, "audio": audio, "backgroundProcessing": backgroundProcessing, "origin": KovaDestination.origin.absoluteString],
                in: nil, in: .page
            )
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                                   replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.webView === web, message.frameInfo.isMainFrame,
                  KovaDestination.isTrusted(message.frameInfo.request.url),
                  let body = message.body as? [String: Any],
                  let id = body["id"] as? String, UUID(uuidString: id) != nil else {
                replyHandler(false, nil)
                return
            }
            if message.name == "kovaEdge" {
                guard !carPlay, unlocked, UIApplication.shared.applicationState == .active,
                      let text = body["text"] as? String, text.utf8.count <= 24576,
                      let path = Bundle.main.path(forResource: "qwen", ofType: "gguf") else {
                    replyHandler(nil, "Local model unavailable")
                    return
                }
                DispatchQueue.global(qos: .userInitiated).async {
                    let output = kova_generate(path, text).map { String(cString: $0) }
                    DispatchQueue.main.async { [weak self] in
                        guard let self, self.unlocked, KovaDestination.isTrusted(self.web?.url), let output else {
                            replyHandler(nil, "Local drafting failed")
                            return
                        }
                        replyHandler(output, nil)
                    }
                }
                return
            }
            if message.name == "kovaNotifications", !carPlay {
                if body["action"] as? String == "disable" {
                    KovaNotifications.shared.disable()
                    replyHandler(true, nil)
                    return
                }
                guard unlocked, UIApplication.shared.applicationState == .active else {
                    replyHandler(false, nil)
                    return
                }
                switch body["action"] as? String {
                case "request": KovaNotifications.shared.requestToken(reply: replyHandler)
                case "refresh": KovaNotifications.shared.refreshToken(reply: replyHandler)
                case "status": KovaNotifications.shared.authorizationStatus(reply: replyHandler)
                default: replyHandler(false, nil)
                }
                return
            }
            if message.name == "kovaStoreKit", !carPlay {
                if body["action"] as? String == "reset" {
                    resetStoreKit()
                    replyHandler(true, nil)
                    return
                }
                guard unlocked, UIApplication.shared.applicationState == .active else {
                    replyHandler(nil, "storekit_unavailable")
                    return
                }
                let generation = storeKitGeneration
                Task { @MainActor [weak self] in
                    guard let self, generation == self.storeKitGeneration,
                          self.unlocked, UIApplication.shared.applicationState == .active,
                          KovaDestination.isTrusted(self.web?.url) else {
                        replyHandler(nil, "storekit_context_changed")
                        return
                    }
                    do {
                        let result = try await self.storeKit.handle(body)
                        guard generation == self.storeKitGeneration,
                              self.unlocked, KovaDestination.isTrusted(self.web?.url) else {
                            replyHandler(nil, "storekit_context_changed")
                            return
                        }
                        replyHandler(result, nil)
                    } catch {
                        replyHandler(nil, "storekit_request_failed")
                    }
                }
                return
            }
            guard let value = body as? [String: String] else {
                replyHandler(false, nil)
                return
            }
            if message.name == "kovaHostedOAuth", !carPlay {
                if value["action"] == "cancel" {
                    hostedOAuth.cancel(id: id)
                    replyHandler(true, nil)
                    return
                }
                guard unlocked, UIApplication.shared.applicationState == .active,
                      activeNavigation == nil, KovaDestination.isTrusted(web?.url),
                      value["action"] == "start", let provider = value["provider"],
                      let url = value["url"], let callback = value["callbackURL"],
                      let request = KovaHostedOAuthRequest(id: id, provider: provider, url: url, callbackURL: callback),
                      let window = web?.window else { replyHandler(nil, "hosted_oauth_unavailable"); return }
                let generation = hostedOAuthGeneration
                hostedOAuth.start(request, window: window) { [weak self] result, error in
                    guard let self, self.unlocked, generation == self.hostedOAuthGeneration,
                          self.activeNavigation == nil,
                          (result as? [String: String])?["status"] != "authorized" || UIApplication.shared.applicationState == .active,
                          KovaDestination.isTrusted(self.web?.url), self.web?.window === window else {
                        replyHandler(nil, "hosted_oauth_context_changed")
                        return
                    }
                    replyHandler(result, error)
                }
                return
            }
            if message.name == "kovaAppleSignIn" {
                if value["action"] == "cancel" {
                    appleSignIn.cancel(id: id)
                    replyHandler(true, nil)
                    return
                }
                guard unlocked, !carPlay, UIApplication.shared.applicationState == .active,
                      value["action"] == "start", let nonce = value["nonce"],
                      let challenge = value["challenge"], let window = web?.window
                else { replyHandler(nil, "apple_sign_in_unavailable"); return }
                appleSignIn.start(id: id, nonce: nonce, challenge: challenge, window: window) {
                    [weak self] result, error in
                    guard let self, self.unlocked, KovaDestination.isTrusted(self.web?.url) else {
                        replyHandler(nil, "apple_sign_in_context_changed")
                        return
                    }
                    replyHandler(result, error)
                }
                return
            }
            if message.name == "kovaDictation" {
                switch value["action"] {
                case "start", "start-voice":
                    startDictation(id, handsFree: value["action"] == "start-voice", reply: replyHandler)
                case "mute":
                    guard unlocked, id == dictationID, let recorder = dictation,
                          dictationLifetime?.finishing == false, recorder.isRecording else {
                        replyHandler(false, nil)
                        return
                    }
                    recorder.pause()
                    dictationMuted = true
                    speechBegan = nil
                    lastSpeech = nil
                    replyHandler(true, nil)
                case "unmute":
                    guard unlocked, id == dictationID, let recorder = dictation, dictationMuted,
                          let lifetime = dictationLifetime else {
                        replyHandler(false, nil)
                        return
                    }
                    let now = ProcessInfo.processInfo.systemUptime
                    guard lifetime.canResume(at: now) else {
                        _ = finishDictation(id)
                        replyHandler(false, nil)
                        return
                    }
                    let resumed = recorder.record(forDuration: lifetime.remaining(at: now))
                    dictationMuted = !resumed
                    if !resumed { completeDictation(ObjectIdentifier(recorder), success: false) }
                    replyHandler(resumed, nil)
                case "finish":
                    replyHandler(finishDictation(id), nil)
                case "cancel":
                    if id == dictationID { cancelDictation() }
                    replyHandler(true, nil)
                default: replyHandler(false, nil)
                }
                return
            }
            guard message.name == "kovaReadAloud" else { replyHandler(false, nil); return }
            if value["action"] == "stop" {
                if id == readingID { stopReading() }
                replyHandler(true, nil)
                return
            }
            guard unlocked, dictationID == nil,
                  carPlay || UIApplication.shared.applicationState == .active || backgroundReply != .invalid,
                  value["action"] == "play", let audio = value["audio"], audio.utf8.count <= 11_184_812,
                  let data = Data(base64Encoded: audio), !data.isEmpty, data.count <= 8 * 1024 * 1024 else {
                replyHandler(false, nil)
                return
            }
            stopReading()
            let session = AVAudioSession.sharedInstance()
            do {
                let player = try AVAudioPlayer(data: data, fileTypeHint: AVFileType.mp3.rawValue)
                try session.setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
                try session.setActive(true)
                player.delegate = self
                reader = player
                readingID = id
                readingAllowsContinuation = recordedReplyID != nil
                if player.play() {
                    replyHandler(true, nil)
                } else {
                    stopReading()
                    replyHandler(false, nil)
                }
            } catch {
                replyHandler(false, nil)
            }
        }

        func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
            web?.window ?? ASPresentationAnchor()
        }

        private func startGoogleSignIn(_ url: URL) {
            guard web?.window != nil else { return }
            let id = UUID()
            googleSessionID = id
            googleSession?.cancel()
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "kovagpt-native") {
                [weak self] callback, _ in
                Task { @MainActor in
                    guard let self, self.googleSessionID == id else { return }
                    self.googleSessionID = nil
                    self.googleSession = nil
                    if let callback { KovaLaunch.shared.completeGoogleSignIn(callback) }
                }
            }
            googleSession = session
            session.presentationContextProvider = self
            if !session.start() {
                googleSessionID = nil
                googleSession = nil
                UIApplication.shared.open(url)
            }
        }

        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if carPlay {
                decisionHandler(KovaDestination.isAssistantDestination(action.request.url) ? .allow : .cancel)
                return
            }
            guard action.targetFrame?.isMainFrame != false else { decisionHandler(.allow); return }
            guard let url = action.request.url else {
                decisionHandler(.cancel)
                reportBlockedInitialNavigation()
                return
            }
            if KovaDestination.isTrusted(url) {
                guard KovaDestination.isAssistantDestination(url) else {
                    decisionHandler(.cancel)
                    reportBlockedInitialNavigation()
                    return
                }
                if url.path == "/api/auth/google/start",
                   let challenge = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                    .queryItems?.first(where: { $0.name == "native_challenge" })?.value,
                   challenge.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil {
                    decisionHandler(.cancel)
                    if unlocked && action.sourceFrame.isMainFrame &&
                        KovaDestination.isTrusted(action.sourceFrame.request.url) {
                        startGoogleSignIn(url)
                    }
                    return
                }
                recoveryURL = KovaDestination.recoveryURL(for: url, method: action.request.httpMethod)
                if action.targetFrame == nil {
                    decisionHandler(.cancel)
                    web.load(action.request)
                } else {
                    decisionHandler(.allow)
                }
                return
            }
            decisionHandler(.cancel)
            reportBlockedInitialNavigation()
            guard action.sourceFrame.isMainFrame, KovaDestination.isTrusted(action.sourceFrame.request.url),
                  url.scheme == "https", url.user == nil, url.password == nil,
                  action.navigationType == .linkActivated || url.host == "accounts.google.com" else { return }
            UIApplication.shared.open(url)
        }

        private func reportBlockedInitialNavigation() {
            guard !carPlay, !isPageReady else { return }
            activeNavigation = nil
            report(.failed(.unavailable))
        }

        func webView(_ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            guard response.isForMainFrame else { decisionHandler(.allow); return }
            guard KovaDestination.isAssistantDestination(response.response.url) else {
                decisionHandler(.cancel)
                if !carPlay && !isPageReady {
                    activeNavigation = nil
                    report(.failed(.unavailable))
                }
                return
            }
            if !carPlay, let http = response.response as? HTTPURLResponse,
               let issue = KovaNavigationIssue.fromHTTPStatus(http.statusCode) {
                activeNavigation = nil
                decisionHandler(.cancel)
                report(.failed(issue))
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            let trusted = unlocked && UIApplication.shared.applicationState == .active && frame.isMainFrame && KovaDestination.isTrusted(frame.request.url) &&
                origin.protocol == "https" && origin.host == KovaChatDeployment.origin?.host &&
                (origin.port == 0 || origin.port == 443)
            decisionHandler(trusted ? .prompt : .deny)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard unlocked, message.webView === web, message.frameInfo.isMainFrame,
                  KovaDestination.isTrusted(message.frameInfo.request.url),
                  let value = message.body as? [String: String] else { return }
            if carPlay {
                switch value["action"] {
                case "carplay-voice-state":
                    if let state = value["state"] { onCarPlayState?(state) }
                case "voice-reply-end":
                    if let id = value["id"], id == backgroundReplyID { endBackgroundReply() }
                default: break
                }
                return
            }
            switch value["action"] {
            case "voice-reply-begin":
                if let id = value["id"] { beginBackgroundReply(id) }
            case "voice-reply-end":
                if let id = value["id"], id == backgroundReplyID { endBackgroundReply() }
            case "haptic": UISelectionFeedbackGenerator().selectionChanged()
            case "device-lock": changeLock()
            case "share":
                guard let text = value["text"], !text.isEmpty, text.utf16.count <= 32_768,
                      let web, let root = web.window?.rootViewController else { return }
                var presenter = root
                while let current = presenter.presentedViewController { presenter = current }
                guard !(presenter is UIActivityViewController) else { return }
                let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = web
                sheet.popoverPresentationController?.sourceRect = CGRect(
                    x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1
                )
                presenter.present(sheet, animated: true)
            default: break
            }
        }
    }
}

// Keeps the CarPlay display voice-only. The web view shares the phone app's
// sign-in and uses the same owner-bound transcription and saved reply flow.
@MainActor
final class KovaCarPlayScene: UIResponder, CPTemplateApplicationSceneDelegate {
    private var interface: CPInterfaceController?
    private var web: WKWebView?
    private var coordinator: KovaChatWebView.Coordinator?
    private var timeout: Task<Void, Never>?
    private var statusItem: CPListItem?

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect controller: CPInterfaceController) {
        interface = controller
        render()
    }

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didDisconnect controller: CPInterfaceController) {
        interface = nil
        stop()
    }

    private func render(note: String? = nil) {
        let active = web != nil
        let item = CPListItem(text: active ? "Stop Voice" : "Start Voice", detailText: note)
        statusItem = item
        item.handler = { [weak self] _, completion in
            defer { completion() }
            guard let self else { return }
            if self.web != nil { self.stop() }
            else { self.start() }
        }
        interface?.setRootTemplate(
            CPListTemplate(title: "KovaGPT", sections: [CPListSection(items: [item])]),
            animated: false, completion: nil
        )
    }

    private func start() {
        guard #available(iOS 26.4, *), !UserDefaults.standard.bool(forKey: "kova.device-lock"),
              AVAudioApplication.shared.recordPermission == .granted else {
            render(note: "Set up Voice on your iPhone while parked.")
            return
        }
        let coordinator = KovaChatWebView.Coordinator(changeLock: {})
        coordinator.carPlay = true
        coordinator.unlocked = true
        coordinator.onCarPlayState = { [weak self] state in
            guard let self else { return }
            switch state {
            case "listening":
                self.timeout?.cancel()
                self.timeout = nil
                self.statusItem?.setDetailText("Listening")
            case "working": self.statusItem?.setDetailText("Preparing reply")
            case "speaking": self.statusItem?.setDetailText("Speaking")
            case "ended": self.stop(note: "Voice ended. Tap Start Voice to try again.")
            default: break
            }
        }
        let web = KovaChatWebView.makeWebView(coordinator: coordinator)
        self.coordinator = coordinator
        self.web = web
        render(note: "Connecting")
        web.load(URLRequest(url: KovaDestination.voice.url))
        timeout = Task { @MainActor [weak self] in
            do { try await Task.sleep(for: .seconds(20)) } catch { return }
            self?.stop(note: "Open KovaGPT on your iPhone while parked.")
        }
    }

    private func stop(note: String? = nil) {
        timeout?.cancel()
        timeout = nil
        if let web, let coordinator {
            coordinator.signal("kova-native-audio-interruption")
            web.stopLoading()
            KovaChatWebView.dismantleUIView(web, coordinator: coordinator)
        }
        coordinator = nil
        web = nil
        render(note: note)
    }
}
