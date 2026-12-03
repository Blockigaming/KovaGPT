import { PublicAction } from "./PublicSections";
import { FeatureRailControls } from "./FeatureStudio";
import "./features-showcase.css";

const averageExample = [
  "function average(scores) {",
  "  const sum = scores.reduce((a, b) => a + b, 0);",
  "  return sum / scores.length;",
  "}",
  "",
  "average([80, 90, 100]);",
].join("\n");

export function FeaturesShowcase() {
  return (
    <section className="feature-flagship" aria-labelledby="features-title">
      <div className="feature-masthead">
        <p className="about-kicker">Explore KovaGPT</p>
        <h1 id="features-title">Think it. Make it. Move it forward.</h1>
        <p className="about-lead">One intelligent workspace for whatever comes next.</p>
        <div className="about-actions">
          <PublicAction to="/">Open KovaGPT</PublicAction>
          <a className="public-action is-secondary" href="#feature-directory">
            Explore all features
          </a>
        </div>
      </div>
      <fieldset className="feature-showcase">
        <legend className="feature-sr-only">Explore interactive examples</legend>
        <div className="feature-showcase-controls">
          <div className="feature-mode-picker">
            <label>
              <input type="radio" name="feature-mode" id="feature-mode-chat" defaultChecked />
              <span>Chat</span>
            </label>
            <label>
              <input type="radio" name="feature-mode" id="feature-mode-create" />
              <span>Create</span>
            </label>
            <label>
              <input type="radio" name="feature-mode" id="feature-mode-code" />
              <span>Code</span>
            </label>
            <label>
              <input type="radio" name="feature-mode" id="feature-mode-work" />
              <span>Work</span>
            </label>
          </div>
          <label className="feature-motion">
            <input type="checkbox" />
            Pause effects
          </label>
        </div>
        <div className="feature-stage">
          <img
            className="feature-artwork feature-stage-art"
            src="/images/features/ink-circle.avif"
            alt=""
            width={640}
            height={470}
            decoding="async"
          />
          <div className="feature-scene" data-scene="chat">
            <div className="feature-scene-copy">
              <p className="feature-scene-kicker">01 / Understand</p>
              <h2>Curiosity has no limits.</h2>
              <p>Ask a question, follow your thoughts and find a clearer way forward.</p>
              <PublicAction to="/features/chat" secondary>
                Explore Chat
              </PublicAction>
            </div>
            <div className="feature-window">
              <div className="feature-window-bar">
                <strong>KovaGPT</strong>
                <span>Chat example</span>
              </div>
              <p className="feature-prompt">Explain why the sky changes color at sunset.</p>
              <fieldset className="feature-chat-demo">
                <legend>Choose a response style</legend>
                <div className="feature-demo-options">
                  <label>
                    <input type="radio" name="feature-answer" defaultChecked />
                    <span>Explain</span>
                  </label>
                  <label>
                    <input type="radio" name="feature-answer" id="feature-answer-example" />
                    <span>Use an example</span>
                  </label>
                </div>
                <div className="feature-answer" data-answer="explain">
                  <strong>It is all about light.</strong>
                  <p>
                    At sunset, sunlight travels through more atmosphere. Blue light scatters away,
                    leaving more orange and red light to reach your eyes.
                  </p>
                  <div className="feature-light-diagram" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
                <div className="feature-answer" data-answer="example">
                  <strong>Imagine a long hallway filled with mist.</strong>
                  <p>
                    Shine a light through it. Some colors scatter more than others. A longer path
                    through the atmosphere changes the mix of colors you see.
                  </p>
                  <div className="feature-light-diagram is-example" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              </fieldset>
            </div>
          </div>
          <div className="feature-scene" data-scene="create">
            <div className="feature-scene-copy">
              <p className="feature-scene-kicker">02 / Imagine</p>
              <h2>Give your ideas a shape.</h2>
              <p>
                Explore visual directions and turn a description into a creative starting point.
              </p>
              <PublicAction to="/features/images" secondary>
                Explore Images
              </PublicAction>
            </div>
            <div className="feature-window">
              <div className="feature-window-bar">
                <strong>KovaGPT</strong>
                <span>Design example</span>
              </div>
              <p className="feature-prompt">Design a poster for a community garden.</p>
              <fieldset className="feature-create-demo">
                <legend>Choose a visual direction</legend>
                <div className="feature-demo-options">
                  <label>
                    <input type="radio" name="feature-style" defaultChecked />
                    <span>Botanical</span>
                  </label>
                  <label>
                    <input type="radio" name="feature-style" id="feature-style-editorial" />
                    <span>Editorial</span>
                  </label>
                </div>
                <div className="feature-poster" role="img" aria-label="Community garden poster">
                  <div className="feature-poster-art" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="feature-poster-type">
                    <span>Saturday / 10 AM</span>
                    <strong>Grow together.</strong>
                    <span>Community garden day</span>
                  </div>
                </div>
              </fieldset>
            </div>
          </div>
          <div className="feature-scene" data-scene="code">
            <div className="feature-scene-copy">
              <p className="feature-scene-kicker">03 / Build</p>
              <h2>Make the complex clearer.</h2>
              <p>Understand, draft and improve code while keeping the problem in view.</p>
              <PublicAction to="/features/code" secondary>
                Explore Code
              </PublicAction>
            </div>
            <div className="feature-window">
              <div className="feature-window-bar">
                <strong>KovaGPT</strong>
                <span>Code example</span>
              </div>
              <p className="feature-prompt">Write a function that turns scores into an average.</p>
              <div className="feature-code-sample">
                <span>average.js</span>
                <pre>
                  <code>{averageExample}</code>
                </pre>
              </div>
              <details className="feature-code-result">
                <summary>Inspect example result</summary>
                <p>90 — add the three scores and divide by three.</p>
              </details>
            </div>
          </div>
          <div className="feature-scene" data-scene="work">
            <div className="feature-scene-copy">
              <p className="feature-scene-kicker">04 / Organize</p>
              <h2>Bring the pieces together.</h2>
              <p>Organize context, break work into steps and review what still needs attention.</p>
              <PublicAction to="/features/projects" secondary>
                Explore Projects
              </PublicAction>
            </div>
            <div className="feature-window">
              <div className="feature-window-bar">
                <strong>KovaGPT</strong>
                <span>Project example</span>
              </div>
              <p className="feature-prompt">Help organize a school exhibition project.</p>
              <div className="feature-project-file">Exhibition plan · Example file</div>
              <div className="feature-checklist">
                <strong>Project checklist</strong>
                <label>
                  <input type="checkbox" defaultChecked />
                  Choose a theme
                </label>
                <label>
                  <input type="checkbox" />
                  Review the materials list
                </label>
                <label>
                  <input type="checkbox" />
                  Prepare the presentation
                </label>
              </div>
              <p className="feature-demo-note">Try checking off a step.</p>
            </div>
          </div>
        </div>
        <div className="feature-scene-navigation" aria-label="Example navigation">
          <button type="button" data-scene-prev aria-label="Previous example" disabled>
            ←
          </button>
          <span data-scene-counter>1 / 4</span>
          <button type="button" data-scene-next aria-label="Next example">
            →
          </button>
        </div>
        <p className="feature-demo-note">
          Interactive examples use fixed sample content. No AI or external service is called.
        </p>
      </fieldset>
    </section>
  );
}

export function FeatureSpotlights() {
  return (
    <section className="feature-spotlights" aria-labelledby="feature-spotlight-title" data-feature-rail>
      <div className="about-section-heading">
        <h2 id="feature-spotlight-title">A little more possible.</h2>
        <FeatureRailControls label="highlights" />
      </div>
      <div
        className="feature-spotlight-rail"
        data-rail-track
        role="region"
        aria-label="Feature highlights"
        tabIndex={0}
      >
        <article className="feature-spotlight" data-highlight="search">
          <div className="feature-mini-visual" aria-hidden="true">
            <div className="feature-mini-search">How do solar panels work?</div>
            <div className="feature-mini-source">01 · Find a source</div>
            <div className="feature-mini-source">02 · Compare evidence</div>
          </div>
          <h3>Find better answers.</h3>
          <PublicAction to="/features/search" secondary>
            Search the web
          </PublicAction>
        </article>
        <article className="feature-spotlight" data-highlight="files">
          <div className="feature-mini-visual" aria-hidden="true">
            <div className="feature-mini-document">
              <strong>Project notes</strong>
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="feature-mini-file">Notes.pdf</div>
          </div>
          <h3>Make sense of files.</h3>
          <PublicAction to="/features/files" secondary>
            Work with files
          </PublicAction>
        </article>
        <article className="feature-spotlight" data-highlight="thinking">
          <div className="feature-mini-visual" aria-hidden="true">
            <div className="feature-mini-thought">Question</div>
            <div className="feature-mini-branch" />
            <div className="feature-mini-options">
              <span>Compare</span>
              <span>Check</span>
            </div>
            <div className="feature-mini-thought">A clearer answer</div>
          </div>
          <h3>Explore a different angle.</h3>
          <PublicAction to="/features/reasoning" secondary>
            Thinking
          </PublicAction>
        </article>
        <article className="feature-spotlight" data-highlight="library">
          <div className="feature-mini-visual" aria-hidden="true">
            <div className="feature-mini-library">
              <span>Ideas</span>
              <span>Notes</span>
              <span>Images</span>
              <span>Files</span>
            </div>
          </div>
          <h3>Keep what matters.</h3>
          <PublicAction to="/features/library" secondary>
            Library
          </PublicAction>
        </article>
      </div>
    </section>
  );
}
