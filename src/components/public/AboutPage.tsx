import { Link } from "@tanstack/react-router";
import { PublicShell } from "@/components/public/PublicShell";
import { PublicAction } from "@/components/public/PublicSections";
import { PUBLICATIONS } from "@/lib/publications";
import "./about-page.css";

export function AboutPage() {
  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-about">
        <section className="about-intro" aria-labelledby="about-title">
          <p className="about-kicker">Our Company</p>
          <h1 id="about-title">About</h1>
          <p className="about-lead">
            KovaGPT is an independent AI product. Our mission is to make artificial intelligence
            accessible, useful and responsible for the long-term benefit of humanity.
          </p>
        </section>
        <section className="about-editorial about-vision" aria-labelledby="about-vision">
          <div className="about-editorial-copy">
            <h2 id="about-vision">Our vision for the future of AI</h2>
            <p>
              We believe AI should expand what people can learn, create and accomplish. As these
              systems become more capable, their development should be guided by human wellbeing,
              informed judgment and the needs of future generations.
            </p>
            <p>
              We aim to make progress responsibly, with meaningful safeguards, honest communication
              about limitations and human oversight when decisions have important consequences. Our
              responsibilities extend to the people and communities affected by our products.
            </p>
            <div className="about-actions">
              <PublicAction to="/mission">Our mission</PublicAction>
              <PublicAction to="/charter" secondary>
                Our charter
              </PublicAction>
            </div>
          </div>
          <img
            className="about-editorial-art about-vision-art"
            src="/images/about/vision.webp"
            alt="Watercolor mountain forms in soft blue, gold and rose."
            width={1448}
            height={1086}
            decoding="async"
          />
        </section>
        <section className="about-statement" aria-labelledby="about-long-term">
          <div className="about-statement-copy">
            <h2 id="about-long-term">
              The future of intelligence should be shaped by the people it serves.
            </h2>
            <p>Useful innovation. Responsible development. Lasting human benefit.</p>
          </div>
          <img
            className="about-statement-art"
            src="/images/about/future.webp"
            alt="Luminous rose and gold forms flowing into blue shadows."
            width={1536}
            height={236}
            loading="lazy"
            decoding="async"
          />
        </section>
        <section className="about-principles" aria-labelledby="about-responsibility">
          <h2 id="about-responsibility">Building with responsibility</h2>
          <div className="about-principle-grid">
            <article>
              <h3>Safety by design</h3>
              <p>
                Our approach is to consider risks before expanding capabilities, restrict
                unauthorized actions and make limitations visible. AI can make mistakes, and
                consequential decisions should remain subject to appropriate human review.
              </p>
              <div className="about-actions">
                <PublicAction to="/safety" secondary>
                  AI safety
                </PublicAction>
                <PublicAction to="/trust" secondary>
                  Trust and transparency
                </PublicAction>
              </div>
            </article>
            <article>
              <h3>Privacy and user control</h3>
              <p>
                People deserve to understand how their information is used and make informed choices
                about what they share. We prioritize data minimization, clear permissions and
                accessible controls, with privacy practices explained in our published policies.
              </p>
              <div className="about-actions">
                <PublicAction to="/privacy" secondary>
                  Privacy Policy
                </PublicAction>
                <PublicAction to="/data-controls" secondary>
                  Data controls
                </PublicAction>
                <PublicAction to="/security" secondary>
                  Security
                </PublicAction>
              </div>
            </article>
          </div>
        </section>
        <section className="about-publications" aria-labelledby="about-work">
          <div className="about-section-heading">
            <h2 id="about-work">Learn more about what we do</h2>
            <div className="about-actions">
              <PublicAction to="/research" secondary>
                Research
              </PublicAction>
              <PublicAction to="/overview" secondary>
                Products
              </PublicAction>
            </div>
          </div>
          <div className="about-publication-grid">
            {PUBLICATIONS.slice()
              .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
              .slice(0, 3)
              .map((item) => (
                <Link
                  key={item.slug}
                  to={`/${item.section}/${item.slug}` as never}
                  className="about-publication"
                >
                  <p className="about-kicker">{item.section.replaceAll("-", " ")}</p>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <time dateTime={item.publishedAt}>
                    {new Date(item.publishedAt + "T00:00:00Z").toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </time>
                </Link>
              ))}
          </div>
          <PublicAction to="/company/news" secondary>
            Read more
          </PublicAction>
        </section>
        <section className="about-editorial about-structure" aria-labelledby="about-structure">
          <img
            className="about-editorial-art about-structure-art"
            src="/images/about/structure.webp"
            alt="A sweeping abstract blue wave with a luminous golden center."
            width={1536}
            height={760}
            loading="lazy"
            decoding="async"
          />
          <div className="about-editorial-copy">
            <h2 id="about-structure">Our structure</h2>
            <p>
              Founded on December 31, 2025, KovaGPT is an independent AI product. We develop our
              application and work with external technology providers where appropriate.
            </p>
            <div className="about-actions">
              <PublicAction to="/our-structure" secondary>
                Our structure
              </PublicAction>
            </div>
          </div>
        </section>
        <section className="about-closing" aria-labelledby="about-connect">
          <h2 id="about-connect">Help shape the future of intelligence.</h2>
          <p>
            Learn about our development direction, share feedback or explore future opportunities.
          </p>
          <div className="about-actions">
            <PublicAction to="/contact-support">Contact us</PublicAction>
            <PublicAction to="/careers" secondary>
              Future opportunities
            </PublicAction>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
