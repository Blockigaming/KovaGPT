import "./chat-showcase.css";
import { Link } from "@tanstack/react-router";
import { PublicShell } from "./PublicShell";
import type { WebsitePage } from "@/lib/public-website-catalog.mjs";

const ICON_PATHS = {
  chat: ["M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-4A7.5 7.5 0 1 1 20 11.5Z"],
  arrow: ["M5 12h14", "m13 6 6 6-6 6"],
  send: ["M12 19V5", "M7 10l5-5 5 5"],
  folder: ["M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"],
  check: ["m5 12 4 4L19 6"],
  spark: ["M12 3 14.3 9.7 21 12 14.3 14.3 12 21 9.7 14.3 3 12 9.7 9.7Z"],
  help: [
    "M9 9a3 3 0 1 1 5 2.2c-1.4 1-2 1.8-2 3",
    "M12 18h.01",
    "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  ],
} as const;

function PopIcon({ name, size = 18 }: { name: keyof typeof ICON_PATHS; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function ChatShowcase({ item }: { item: WebsitePage }) {
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="chat-pop">
        <nav className="pop-crumb" aria-label="Breadcrumb">
          <Link to="/">KovaGPT</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">Chat</span>
        </nav>
        <section className="pop-hero" aria-labelledby="pop-heading">
          <span className="pop-hero-mark" aria-hidden="true">
            <PopIcon name="chat" size={25} />
          </span>
          <h1 id="pop-heading">{item.title}</h1>
          <p>
            Start with a question. Build toward an <strong>answer you can use.</strong>
          </p>
          <Link to={item.related[0].to as never} className="pop-primary">
            Start chatting <PopIcon name="arrow" size={15} />
          </Link>
        </section>
        <div className="pop-grid">
          {item.sections.map((section, index) => (
            <section
              key={section.title}
              id={`section-${index + 1}`}
              className="pop-card"
              aria-labelledby={`pop-section-${index}`}
            >
              <div className="pop-art" aria-hidden="true">
                {index === 0 ? (
                  <div className="pop-dialog">
                    <div className="pop-msg question">Explain this in simple terms.</div>
                    <div className="pop-msg answer">
                      <span className="pop-symbol">
                        <PopIcon name="spark" size={19} />
                      </span>
                      <strong>Here’s a simpler way to understand it.</strong>
                    </div>
                    <div className="pop-msg follow">
                      Can you give me an example?
                      <span className="pop-symbol">
                        <PopIcon name="send" size={15} />
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="pop-stack">
                    {(
                      [
                        ["chat", "New chat"],
                        ["folder", "Projects"],
                        ["check", "Review and refine"],
                      ] as const
                    ).map(([name, label]) => (
                      <div className="pop-layer" key={name}>
                        <span className="pop-layer-icon">
                          <PopIcon name={name} size={18} />
                        </span>
                        {label}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="pop-text">
                <h2 id={`pop-section-${index}`}>{section.title}</h2>
                <p>{section.body}</p>
                {section.points.length > 0 && (
                  <ul className="pop-points">
                    {section.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ))}
        </div>
        <nav className="pop-links" aria-label="Continue exploring">
          {item.related.map((related, index) => (
            <Link to={related.to as never} key={related.to}>
              {related.label}
              <PopIcon name={index ? "help" : "arrow"} size={16} />
            </Link>
          ))}
        </nav>
      </main>
    </PublicShell>
  );
}
