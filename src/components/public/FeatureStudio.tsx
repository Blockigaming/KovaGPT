import { PublicAction } from "./PublicSections";
import "./features-motion.css";

export function FeatureRailControls({ label }: { label: string }) {
  return (
    <div className="feature-rail-controls">
      <button type="button" data-rail-prev aria-label={"Previous " + label} disabled>
        <span aria-hidden="true">←</span>
      </button>
      <input
        type="range"
        min={0}
        max={100}
        defaultValue={0}
        aria-label={"Scroll " + label}
        data-rail-progress
      />
      <button type="button" data-rail-next aria-label={"Next " + label}>
        <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}

export function FeatureStudio() {
  return (
    <section className="feature-studio" aria-labelledby="feature-studio-title" data-feature-rail>
      <div className="about-section-heading">
        <div>
          <p className="about-kicker">A closer look</p>
          <h2 id="feature-studio-title">Try a different way to work.</h2>
        </div>
        <FeatureRailControls label="experiments" />
      </div>
      <div
        className="feature-studio-rail"
        data-rail-track
        role="region"
        aria-label="Interactive experiments"
        tabIndex={0}
      >
        <article className="feature-experiment" data-experiment="design">
          <div className="feature-experiment-visual feature-compare">
            <div className="feature-compare-before" aria-hidden="true">
              <span>FORM / 01</span>
              <div className="feature-compare-shapes">
                <i />
                <i />
                <i />
              </div>
              <strong>
                Make room
                <br />
                for ideas.
              </strong>
            </div>
            <div className="feature-compare-after" aria-hidden="true">
              <span>FORM / 02</span>
              <div className="feature-compare-shapes">
                <i />
                <i />
                <i />
              </div>
              <strong>
                Make room
                <br />
                for ideas.
              </strong>
            </div>
            <div className="feature-compare-divider" aria-hidden="true">
              <span>↔</span>
            </div>
          </div>
          <div className="feature-experiment-copy">
            <p className="about-kicker">01 / Create</p>
            <h3>Explore two creative directions.</h3>
            <p>Drag to compare two original poster compositions.</p>
            <label className="feature-lab-range">
              Compare designs
              <input type="range" min={0} max={100} defaultValue={50} data-compare-control />
            </label>
            <PublicAction to="/features/images" secondary>
              Explore Images
            </PublicAction>
          </div>
        </article>
        <article className="feature-experiment" data-experiment="plan">
          <div className="feature-experiment-visual feature-plan-visual">
            <p>Reading plan · 7 days</p>
            <strong>
              <span data-plan-total>70</span> pages
            </strong>
            <div className="feature-plan-bars" aria-hidden="true">
              {["M", "T", "W", "T", "F", "S", "S"].map((day, index) => (
                <div key={index}>
                  <i />
                  <span>{day}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="feature-experiment-copy">
            <p className="about-kicker">02 / Plan</p>
            <h3>See the impact of a small change.</h3>
            <p>Adjust a daily reading goal and watch the weekly total update.</p>
            <label className="feature-lab-range">
              <span>
                Pages per day: <span data-plan-daily>10</span>
              </span>
              <input type="range" min={5} max={30} step={5} defaultValue={10} data-plan-control />
            </label>
            <PublicAction to="/features/reasoning" secondary>
              Explore Thinking
            </PublicAction>
          </div>
        </article>
        <article className="feature-experiment" data-experiment="write">
          <div className="feature-experiment-visual feature-writing-visual">
            <div className="feature-writing-paper">
              <span>Draft · Sample</span>
              <p data-writing-result>
                Join us on Saturday for a creative afternoon at the community garden. Bring a friend
                and your ideas.
              </p>
            </div>
            <div className="feature-writing-tag">Your voice, your choice.</div>
          </div>
          <div className="feature-experiment-copy">
            <p className="about-kicker">03 / Refine</p>
            <h3>Find the right tone.</h3>
            <p>Choose a style to see a different version of the same invitation.</p>
            <div className="feature-tone-options" role="group" aria-label="Invitation tone">
              <button type="button" data-tone="friendly" aria-pressed="true">
                Friendly
              </button>
              <button type="button" data-tone="concise" aria-pressed="false">
                Concise
              </button>
              <button type="button" data-tone="formal" aria-pressed="false">
                Formal
              </button>
            </div>
            <PublicAction to="/features/chat" secondary>
              Explore Chat
            </PublicAction>
          </div>
        </article>
      </div>
      <p className="feature-demo-note">Interactive samples, not live AI requests.</p>
    </section>
  );
}
