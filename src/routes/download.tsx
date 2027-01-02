import "@/components/public/download-review.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import {
  canPromptInstall,
  noServerPrompt,
  promptPwaInstall,
  subscribeInstallPrompt,
} from "@/lib/pwa/install";

export const Route = createFileRoute("/download")({
  head: () => ({ meta: [{ title: "Download KovaGPT" }] }),
  component: DownloadPage,
});

const platforms = [
  {
    id: "mac",
    name: "Mac",
    browser: "Safari, Chrome or Edge",
    description: "Install the web app from a supported browser and launch it in its own window.",
    steps: [
      ["Open KovaGPT", "Visit kovagpt.com in Safari, Chrome or Edge."],
      [
        "Add the app",
        "In Safari, choose File, then Add to Dock. In Chrome or Edge, use the install icon when available.",
      ],
      ["Launch from your device", "Open the new shortcut from your Dock or applications."],
    ],
  },
  {
    id: "windows",
    name: "Windows",
    browser: "Chrome or Edge",
    description: "Keep KovaGPT in a dedicated window with its own shortcut.",
    steps: [
      ["Open KovaGPT", "Visit kovagpt.com in Chrome or Edge."],
      ["Install from the browser", "Choose the install icon when your browser offers it."],
      ["Open your shortcut", "Launch the installed web app from Windows."],
    ],
  },
  {
    id: "ios",
    name: "iPhone & iPad",
    browser: "Safari",
    description: "Add KovaGPT to your Home Screen for easy access on iPhone or iPad.",
    steps: [
      ["Open in Safari", "Visit kovagpt.com on your iPhone or iPad."],
      ["Use the Share menu", "Tap Share, then Add to Home Screen."],
      ["Add the shortcut", "Confirm the name and tap Add. Open KovaGPT from your Home Screen."],
    ],
  },
  {
    id: "android",
    name: "Android",
    browser: "Chrome",
    description: "Install the web app or add its shortcut to your Android Home Screen.",
    steps: [
      ["Open KovaGPT", "Visit kovagpt.com in Chrome."],
      ["Open the browser menu", "Choose Install app or Add to Home screen, if offered."],
      ["Confirm and launch", "Follow the browser instructions, then open the new shortcut."],
    ],
  },
] as const;

type PlatformId = (typeof platforms)[number]["id"];

function DeviceIcon({ id }: { id: PlatformId }) {
  return (
    <svg
      viewBox="0 0 64 56"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {id === "mac" ? (
        <>
          <rect x="7" y="5" width="50" height="34" rx="3" />
          <path d="M26 39v8m12-8v8M21 48h22" />
        </>
      ) : id === "windows" ? (
        <>
          <rect x="5" y="5" width="54" height="36" rx="3" />
          <path d="M24 41v7m16-7v7M18 49h28" />
          <path d="M24 13h7v8h-7zm11 0h7v8h-7zm-11 12h7v8h-7zm11 0h7v8h-7z" />
        </>
      ) : id === "ios" ? (
        <>
          <rect x="25" y="5" width="33" height="44" rx="5" />
          <rect x="6" y="17" width="21" height="34" rx="5" fill="var(--download-icon-fill)" />
          <path d="M12 21h9m-3 25h-3M39 45h5" />
        </>
      ) : (
        <>
          <rect x="19" y="4" width="26" height="46" rx="6" />
          <path d="M27 9h10M30 45h4M26 19l3 3m9-3-3 3M24 28a8 8 0 0 1 16 0z" />
          <path d="M28 25h.1m8 0h.1" />
        </>
      )}
    </svg>
  );
}

function DownloadPage() {
  const available = useSyncExternalStore(subscribeInstallPrompt, canPromptInstall, noServerPrompt);
  const [selected, setSelected] = useState<PlatformId>("mac");
  const [installError, setInstallError] = useState("");
  const platform = platforms.find((item) => item.id === selected) ?? platforms[0];

  async function install() {
    setInstallError("");
    try {
      await promptPwaInstall();
    } catch {
      setInstallError("Use your browser’s install command to install KovaGPT.");
    }
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="download-review">
        <section className="download-intro">
          <p className="download-eyebrow">Download KovaGPT</p>
          <h1>KovaGPT on your devices</h1>
          <p className="download-lead">
            Take your workspace with you. Open KovaGPT in your browser or install the web app for a
            dedicated window and quick access.
          </p>
          <div className="download-actions">
            <Link to="/" className="download-cta">
              Open KovaGPT
            </Link>
            <a href="#platforms" className="download-secondary">
              Installation instructions <span aria-hidden="true">↓</span>
            </a>
            {available && (
              <button className="download-cta" type="button" onClick={() => void install()}>
                Install KovaGPT
              </button>
            )}
          </div>
          <span role="status" className="download-install-status">
            {installError}
          </span>
        </section>
        <section id="platforms" aria-labelledby="platform-heading">
          <h2 className="download-platform-label" id="platform-heading">
            Choose your device
          </h2>
          <div className="download-platforms" role="group" aria-label="Choose your device">
            {platforms.map((item) => (
              <button
                key={item.id}
                type="button"
                className="download-platform"
                data-platform={item.id}
                aria-pressed={selected === item.id}
                onClick={() => setSelected(item.id)}
              >
                <DeviceIcon id={item.id} />
                <span className="download-chosen" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <circle cx="12" cy="12" r="9" />
                    <path d="m8 12 3 3 5-6" />
                  </svg>
                </span>
                <span className="download-device-name">{item.name}</span>
                <span className="download-browser-name">{item.browser}</span>
              </button>
            ))}
          </div>
          <section className="download-guide" aria-labelledby="download-guide-title">
            <div>
              <p className="download-eyebrow">Web app installation</p>
              <h2 id="download-guide-title" aria-live="polite">
                Install on {platform.name}
              </h2>
              <p>{platform.description}</p>
              <Link to="/" className="download-cta">
                Open KovaGPT <span aria-hidden="true">↗</span>
              </Link>
            </div>
            <ol className="download-steps">
              {platform.steps.map(([title, description], index) => (
                <li className="download-step" key={title}>
                  <span className="download-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <p className="download-availability">
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v5m0-9h.01" />
            </svg>
            <span>
              Installation depends on your browser and device. KovaGPT is available on the web; no
              separate native installer or app-store download is listed.
            </span>
          </p>
          <p className="download-native">
            Already have the desktop app? <a href="kovagpt://open">Open installed native app</a>.{" "}
            <Link to="/computer-control">Learn about Computer Control</Link>.
          </p>
        </section>
        <section className="download-faq" aria-labelledby="download-faq-title">
          <h2 id="download-faq-title">Frequently asked questions</h2>
          <div className="download-faq-grid">
            <details>
              <summary>
                Is there a native KovaGPT app?
                <span aria-hidden="true" />
              </summary>
              <p>
                The website is the supported entry point. A separate desktop installer or app-store
                download is not listed here.
              </p>
            </details>
            <details>
              <summary>
                Can I install KovaGPT from my browser?
                <span aria-hidden="true" />
              </summary>
              <p>
                Yes, when your browser supports web-app installation or a Home Screen shortcut.
                Follow the instructions for your device above.
              </p>
            </details>
            <details>
              <summary>
                Will my account be the same on another device?
                <span aria-hidden="true" />
              </summary>
              <p>
                Sign in with the same account to access account-owned work, subject to normal
                sign-in and security checks.
              </p>
            </details>
            <details>
              <summary>
                What if the install option does not appear?
                <span aria-hidden="true" />
              </summary>
              <p>
                You can continue using KovaGPT in your browser. For help, visit the{" "}
                <Link to="/help">Help Center</Link>.
              </p>
            </details>
          </div>
        </section>
        <section className="download-support">
          <div>
            <h2>Need a hand getting started?</h2>
            <p>Find help with your account, browser or installation.</p>
          </div>
          <Link to="/help" className="download-cta">
            Visit the Help Center
          </Link>
        </section>
      </main>
    </PublicShell>
  );
}
