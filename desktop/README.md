# KovaGPT desktop preview

A real Electron desktop shell that displays https://kovagpt.com in its own native window. It uses the live website's interface and services; it is not a second UI implementation. Sign in inside the app. Browser cookies are not imported.

## Development

```sh
cd desktop
npm ci
npm test
npm start
npm run dist
```

The separate package does not change the web app's dependency tree. Electron, electron-builder and transitive dependencies are pinned in the lockfile. The Desktop app preview workflow builds Mac Apple Silicon, Mac Intel, Windows x64 and Linux x64 artifacts on PRs touching this directory. Preview builds are unsigned and are not automatically published. A ChromeOS device can install the existing web app from the browser; these native packages target macOS, Windows and Linux.

`kovagpt://open` launches or focuses the installed app. Protocol links cannot supply URLs, commands or authentication tokens. macOS registration comes from the package; NSIS/deb integrate the protocol. AppImage integration depends on the Linux desktop.

Remote renderers have sandboxing, context isolation and web security enabled, with no Node integration or page-callable IPC. External HTTPS links require confirmation and open in the system browser; other schemes and cross-origin redirects are blocked. Camera, microphone and notifications require a native permission choice from the Kova main frame. Local files use the web app's existing user-initiated chooser.

## Release acceptance

Before public distribution, install the artifacts on each target OS and verify password sign-in, window persistence, `kovagpt://open`, attachment selection, drawing, voice permissions and sign-out. Google sign-in through a system browser needs a separately reviewed session handoff; embedded Google login is not certified. macOS needs Developer ID signing and notarization, Windows needs a trusted signing certificate, and the public download page should link only to a verified release. There is no native background execution or native auto-updater in this preview. Updating the website updates its rendered UI; Electron security updates require a new package.

Official references: [Electron security](https://www.electronjs.org/docs/latest/tutorial/security), [packaging](https://www.electronjs.org/docs/latest/tutorial/application-distribution), [protocol lifecycle](https://www.electronjs.org/docs/latest/api/app#event-open-url-macos), [electron-builder configuration](https://www.electron.build/configuration/).

## Computer Use preview

On Windows and macOS, type “Open Calculator” or “Use my computer to …” into the normal chat composer. Continue from the inline request, optionally sharing one window. Action approvals and progress appear in that same message. Change the defaults in Settings → Security → Computer Use. The isolated preload mounts closed shadow trees inside chat and Settings. The page registers a session provider for authenticated planning on the pinned Kova origin. It has no command API. A trusted user click starts the request. The native process checks the origin and top frame and confirms changes to persistent grants. Replaying chat history cannot replay an action. The request and result remain in the current chat, subject to its history settings.

Each task sends one clean temporary instant turn through the existing chat meter. An optional window snapshot counts as an image upload. The server requires effective Plus or Pro access, including qualifying active workspace seats. Enterprise contracts must provision those seats. Older servers cannot authorize execution. Avoid using an old server for testing because a normal chat request can still consume usage.

Settings apply to the OS profile. Ask every time is the default. Custom rules control listed apps, drafts and navigation. Always allow skips those prompts. Other installed apps require individual approval even in Always allow mode. For example, enter “Use my computer to open Figma” with the exact installed name. The lookup takes place on the computer. A missing, ambiguous or disallowed app must not launch. A successful launch does not imply that the app exposes controls to accessibility tools. Share its window separately for subsequent steps. Other named buttons still require confirmation. Only the explicitly previewed snapshot goes to Kova. A plan can include up to six steps including named text fields, checkboxes, scrolling and at most one final button press. Text changes and checkboxes require individual confirmation. Stop cancels pending work but cannot undo completed actions. Drafts are local temporary text files. Use Save As to keep them.

The separate KovaGPT-Staging artifacts use only the existing Azure staging host, a separate app identity and independent settings. Test the same web commit on staging before using those builds. The offline native fixture records observed control changes on each OS in both themes. A permission failure blocks verification.

Before release, verify signed builds with actual screen recording, automation and accessibility permissions, cancellation, sign-out, quota exhaustion, revoked seats and both appearance modes. This preview does not grant general keyboard, terminal or filesystem access.
