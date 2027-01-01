import LocalAuthentication
import SwiftUI

@MainActor
final class KovaLaunch: ObservableObject {
    static let shared = KovaLaunch()
    struct Request {
        let id = UUID()
        let destination: KovaDestination
        var exchangeURL: URL? = nil
    }
    @Published private(set) var request = Request(destination: .chat)

    func completeGoogleSignIn(_ callback: URL) {
        guard var parts = URLComponents(url: callback, resolvingAgainstBaseURL: false),
              parts.scheme == "kovagpt-native", parts.host == "google",
              parts.user == nil, parts.password == nil, parts.port == nil,
              parts.fragment == nil, parts.percentEncodedPath == "/exchange",
              let query = parts.queryItems, query.count == 2,
              Set(query.map(\.name)) == ["handoff", "binding"],
              query.allSatisfy({ ($0.value?.utf8.count ?? 0) > 0 && ($0.value?.utf8.count ?? 0) <= 4096 })
        else { return }
        parts.scheme = "https"
        parts.host = KovaChatDeployment.origin?.host
        parts.path = "/api/auth/google/exchange"
        guard let url = parts.url, KovaDestination.isTrusted(url) else { return }
        request = Request(destination: .chat, exchangeURL: url)
    }

    func open(_ destination: KovaDestination) {
        request = Request(destination: destination)
    }
}

@main
struct KovaChatApp: App {
    @UIApplicationDelegateAdaptor(KovaNotificationDelegate.self) private var notificationDelegate
    @StateObject private var launch = KovaLaunch.shared

    var body: some Scene {
        WindowGroup {
            KovaChatWindow(request: launch.request)
                .onOpenURL { url in
                    if let destination = KovaDestination(shortcutURL: url) { launch.open(destination) }
                    else { launch.completeGoogleSignIn(url) }
                }
        }
    }
}

enum KovaNativeAppearance: String {
    case dark, light, system

    var colorScheme: ColorScheme? {
        switch self {
        case .dark: return .dark
        case .light: return .light
        case .system: return nil
        }
    }
}

private struct KovaChatWindow: View {
    let request: KovaLaunch.Request
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var systemColorScheme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @AppStorage("kova.native-appearance") private var appearance = KovaNativeAppearance.dark
    @AppStorage("kova.device-lock") private var lockEnabled = false
    @State private var unlocked = !UserDefaults.standard.bool(forKey: "kova.device-lock")
    @State private var verifying = false
    @State private var error: String?
    @State private var navigationState: KovaNavigationState = .loading
    @State private var retryID: UUID?

    var body: some View {
        ZStack {
            KovaChatWebView(
                request: request, unlocked: unlocked, retryID: retryID,
                changeLock: changeLock, reportNavigation: { navigationState = $0 },
                reportAppearance: { if appearance != $0 { appearance = $0 } }
            )
                .accessibilityHidden(!unlocked || scenePhase != .active || navigationState != .ready)
                .opacity(unlocked && scenePhase == .active && navigationState == .ready ? 1 : 0)
                .allowsHitTesting(unlocked && scenePhase == .active && navigationState == .ready)
            if unlocked && scenePhase == .active {
                switch navigationState {
                case .loading:
                    ProgressView("Opening KovaGPT…")
                        .padding(24)
                case .ready:
                    EmptyView()
                case .failed(let issue):
                    ScrollView {
                        VStack(spacing: 16) {
                            Image(systemName: issue == .offline ? "wifi.slash" : "arrow.clockwise")
                                .font(.largeTitle)
                                .foregroundStyle(.secondary)
                                .accessibilityHidden(true)
                            Text(issue.title)
                                .font(.title2.weight(.semibold))
                                .accessibilityAddTraits(.isHeader)
                            Text(issue.message)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                            Button("Try again") { retryID = UUID() }
                                .buttonStyle(.borderedProminent)
                                .controlSize(.large)
                        }
                        .frame(maxWidth: 420)
                        .padding(24)
                        .frame(maxWidth: .infinity)
                    }
                    .defaultScrollAnchor(.center)
                }
            }
            if !unlocked && scenePhase == .active {
                VStack(spacing: 20) {
                    Image(systemName: "lock").font(.largeTitle).accessibilityHidden(true)
                    Text("KovaGPT is locked").font(.title2.weight(.semibold))
                    Button("Unlock KovaGPT") { verify(enabling: false) }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                        .disabled(verifying)
                    if let error { Text(error).font(.callout) }
                }
                .padding(24)
            }
        }
        .background(windowSurface.ignoresSafeArea())
        .preferredColorScheme(appearance.colorScheme)
        .onChange(of: scenePhase) { _, phase in
            if phase == .background && lockEnabled { unlocked = false }
        }
        .alert("Device lock", isPresented: Binding(
            get: { unlocked && error != nil },
            set: { if !$0 { error = nil } }
        )) {
            Button("OK", role: .cancel) { error = nil }
        } message: {
            Text(error ?? "")
        }
    }

    private var windowSurface: Color {
        let dark = appearance == .dark || (appearance == .system && systemColorScheme == .dark)
        // Match the web surface's published phone/regular dark theme colors.
        let value: Double = horizontalSizeClass == .compact ? 17.0 / 255 : 25.0 / 255
        return dark ? Color(red: value, green: value, blue: value) : .white
    }

    private func changeLock() {
        let context = LAContext()
        var failure: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &failure) else {
            error = "Set up a device passcode in Settings to use device lock."
            return
        }
        verify(enabling: !lockEnabled, context: context, changingPreference: true)
    }

    private func verify(enabling: Bool, context: LAContext = LAContext(), changingPreference: Bool = false) {
        guard !verifying else { return }
        verifying = true
        error = nil
        Task { @MainActor in
            defer { verifying = false }
            do {
                let reason = changingPreference ? "Change the KovaGPT device lock" : "Unlock KovaGPT"
                guard try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) else { return }
                if changingPreference { lockEnabled = enabling }
                unlocked = true
            } catch {
                self.error = "Device authentication did not finish. Try again."
            }
        }
    }
}
