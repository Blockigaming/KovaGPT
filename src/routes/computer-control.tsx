import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicShell } from "@/components/public/PublicShell";
import "@/styles/computer-control.css";

export const Route = createFileRoute("/computer-control")({
  head: () => ({
    meta: [
      { title: "Computer Control | KovaGPT" },
      {
        name: "description",
        content:
          "Open KovaGPT on Mac or Windows to request actions and review permissions in chat.",
      },
    ],
  }),
  component: ComputerControlPage,
});

function ComputerControlPage() {
  const [device, setDevice] = useState<"loading" | "desktop" | "browser" | "other">("loading");
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const ua = navigator.userAgent;
    const supported =
      /Windows NT|Macintosh/i.test(ua) &&
      !/Mobile|Android|iPhone|iPad/i.test(ua) &&
      !(/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    // The isolated desktop preload may finish after hydration.
    const update = () =>
      setDevice(
        root.dataset.kovaComputer === "desktop" ? "desktop" : supported ? "browser" : "other",
      );
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-kova-computer"] });
    update();
    return () => observer.disconnect();
  }, []);
  const native = device === "desktop";
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="computer-guide">
        <svg
          width="44"
          height="44"
          viewBox="0 0 32 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="4" width="28" height="19" rx="4" />
          <path d="M16 23v5m-6 0h12M13 10l3 8 1.5-3.5L21 13z" />
        </svg>
        <h1>Computer Control</h1>
        <p>Ask Kova to open apps, draft text or navigate a window on your Mac or Windows PC.</p>
        <div className="computer-actions">
          {native && <Link to="/">Open chat</Link>}
          {device === "browser" && (
            <a href="kovagpt://open" onClick={() => setAttempted(true)}>
              Open desktop app
            </a>
          )}
          {device === "other" && <strong>Continue on a Mac or Windows PC</strong>}
          {native && (
            <Link to="/" search={{ settings: "security" }}>
              Manage permissions
            </Link>
          )}
        </div>
        <div role="status">
          {device === "browser" &&
            (attempted
              ? "Nothing opened? Start KovaGPT from Applications on Mac or the Start menu on Windows. If you only have the browser shortcut, you’ll need the native desktop app."
              : "Opens the installed desktop app. No request is sent.")}
          {device === "other" &&
            "Open kovagpt.com/computer-control on that computer. This device can’t control it remotely."}
          {native && "You’re in the desktop app. Enter your request in chat."}
        </div>
        <section aria-labelledby="computer-start">
          <h2 id="computer-start">Try it with Calculator</h2>
          <ol>
            <li>
              Sign in to the desktop app with a Plus or Pro account or an eligible workspace seat.
            </li>
            <li>
              Start a new chat and type <strong>“Open Calculator”</strong>.
            </li>
            <li>
              Choose <strong>Continue</strong>, then review any permission prompts. You can open
              Calculator without sharing a window.
            </li>
          </ol>
        </section>
        <p className="computer-note">
          Change when Kova asks for permission in{" "}
          <strong>Settings → Security → Computer Use</strong> on that computer.
        </p>
        {!native && (
          <p className="computer-note">
            The <Link to="/download">browser shortcut</Link> doesn’t support Computer Control. A
            public desktop installer isn’t available yet.
          </p>
        )}
      </main>
    </PublicShell>
  );
}
