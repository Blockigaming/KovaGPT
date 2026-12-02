import "./company-overview.css";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { NovaLogo } from "@/components/NovaLogo";
import { PublicShell } from "@/components/public/PublicShell";
import { PublicAction, PublicHero } from "@/components/public/PublicSections";

const values = [
  ["Question what's possible", "We approach problems with curiosity, challenge existing limitations, and pursue better solutions through experimentation, reasoning, and continuous improvement."],
  ["Intelligence without complexity", "Powerful technology should be intuitive. We design sophisticated AI experiences that are accessible, practical, and effortless to use."],
  ["Build with purpose", "Every feature should solve a meaningful problem. We prioritize reliability, usefulness, performance, and thoughtful design over unnecessary complexity."],
  ["Move forward continuously", "Progress comes from experimentation, learning, and refinement. We're committed to improving our technology and delivering meaningful advancements."],
  ["Trust by design", "Privacy, security, transparency, and responsible development guide how we build our products and shape their future."],
] as const;

const development = [
  ["KovaGPT", "A unified AI experience", "/features"],
  ["Kova Models", "Intelligence designed for different needs", "/developers/models"],
  ["Kova Voice", "Natural, intuitive conversations", "/features/voice"],
  ["Kova Developer Platform", "Tools for building with AI", "/developers"],
  ["Kova Enterprise", "Intelligence for organizations", "/business/enterprise"],
  ["Kova Agents", "Intelligent assistance for complex tasks", "/features/agents"],
  ["Kova Browser", "AI-powered web interaction", "/features/cloud-browser"],
  ["Kova Research", "Deeper exploration and understanding", "/features/research"],
] as const;

const topics = [
  ["Product", "Discover the Kova experience", "/features"],
  ["Research", "Advancing intelligent reasoning", "/features/reasoning"],
  ["Developers", "Building with the Kova API", "/developers/docs"],
  ["Enterprise", "Intelligence for the modern organization", "/business/enterprise"],
  ["Company", "Our vision for the future of artificial intelligence", "/company/mission"],
] as const;

const cookieKey = "kova-public-cookie-preferences-v1";
const dismissedKey = "kova-public-cookie-notice-dismissed-v1";
type Preferences = { analytics: boolean; personalization: boolean };
const denied: Preferences = { analytics: false, personalization: false };

export function CompanyOverview() {
  const [preferences, setPreferences] = useState<Preferences>(denied);
  const [draft, setDraft] = useState<Preferences>(denied);
  const [visible, setVisible] = useState(false);
  const [settings, setSettings] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const noticeHeading = useRef<HTMLHeadingElement>(null);
  const privacyButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(cookieKey);
      const saved = raw ? JSON.parse(raw) : null;
      if (saved?.version === 1 && typeof saved.analytics === "boolean" && typeof saved.personalization === "boolean") {
        setPreferences({ analytics: saved.analytics, personalization: saved.personalization });
      } else {
        setVisible(window.sessionStorage.getItem(dismissedKey) !== "true");
      }
    } catch {
      setVisible(true);
    }
  }, []);

  useEffect(() => {
    if (visible && settings) noticeHeading.current?.focus();
  }, [visible, settings]);

  function closeNotice() {
    try { window.sessionStorage.setItem(dismissedKey, "true"); } catch { /* Optional storage may be blocked. */ }
    setVisible(false);
    setSettings(false);
    setDraft(preferences);
    if (restoreFocus.current) privacyButton.current?.focus();
    restoreFocus.current = false;
  }

  function save(next: Preferences) {
    try {
      window.localStorage.setItem(cookieKey, JSON.stringify({ version: 1, ...next }));
      setPreferences(next);
      setDraft(next);
      setStorageFailed(false);
      closeNotice();
    } catch {
      setStorageFailed(true);
    }
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="public-company-overview">
        <div className="company-hero">
          <PublicHero eyebrow="Our mission" title="Make intelligence accessible to everyone." description="We're building artificial intelligence that expands human potential. From advanced reasoning and creative expression to research, automation, and real-world problem-solving, Kova is designed to help people accomplish more.">
            <a className="public-action" href="/overview?view=products">Explore Kova</a>
            <PublicAction to="/contact-support" secondary>Contact Us</PublicAction>
          </PublicHero>
          <div className="company-brand-art" aria-hidden="true">
            <div className="company-art-orbit" /><div className="company-art-orbit" /><div className="company-art-orbit" />
            <NovaLogo decorative mark className="company-art-mark" />
            <span>INTELLIGENCE / HUMAN POTENTIAL</span>
          </div>
        </div>
        <div className="company-facts" aria-label="About KovaGPT">
          <span>Founded <time dateTime="2025-12-31">December 31, 2025</time></span>
          <span>Independent AI Development</span><span>One Connected AI Ecosystem</span><span>Built for Everyone</span>
        </div>
        <nav className="company-quicklinks" aria-label="Company resources">
          <Link to={"/business/enterprise" as never}>Enterprise</Link>
          <Link to={"/developers" as never}>Developers</Link><Link to={"/trust" as never}>Trust</Link><Link to={"/company/mission" as never}>Company</Link><Link to={"/contact-sales" as never}>Contact Sales</Link><Link to="/">Try Kova</Link>
        </nav>
        <section className="company-section company-values" aria-labelledby="company-values">
          <div className="company-section-intro"><p className="company-kicker">At our core</p><h2 id="company-values">What drives us.</h2><p>We believe artificial intelligence should empower people, remove limitations, and create opportunities that were previously out of reach.</p></div>
          <div className="company-values-list">{values.map(([title, description], index) => <article key={title} className="company-value"><span aria-hidden="true">0{index + 1}</span><div><h3>{title}</h3><p>{description}</p></div></article>)}</div>
        </section>
        <section className="company-section company-journey" aria-labelledby="company-journey">
          <p className="company-kicker">Our journey</p><h2 id="company-journey">Building the next generation of intelligence.</h2><p>From an independent idea to an interconnected AI platform, every step brings us closer to making intelligence more capable and accessible.</p>
          <div className="company-milestone"><time dateTime="2025-12-31">December 31, 2025</time><h3>KovaGPT founded</h3></div>
          <h3 className="company-focus-title">Our development focus</h3><p className="company-availability">Explore our areas of development. Access and availability depend on the product, plan, and deployed services.</p>
          <div className="company-development" role="region" aria-label="Our development focus" tabIndex={0}>{development.map(([name, description, to], index) => <Link key={name} to={to as never} className="company-development-card"><span className="company-card-number">0{index + 1}</span><NovaLogo decorative mark className="company-card-mark" /><div><h3>{name}</h3><p>{description}</p></div></Link>)}</div>
          <p className="company-scroll-tip">Scroll horizontally or swipe to explore every area.</p>
        </section>
        <section className="company-section company-innovation" aria-labelledby="company-innovation"><h2 id="company-innovation">Innovation without boundaries.</h2><p>We believe meaningful innovation can come from anywhere. Our goal is to create technology that connects people, ideas, and opportunities across industries and communities.</p><div className="public-actions"><PublicAction to="/company/careers">Explore Opportunities</PublicAction><PublicAction to="/contact-support" secondary>Contact Us</PublicAction></div></section>
        <section className="company-section" aria-labelledby="company-updates"><div className="company-section-intro"><p className="company-kicker">Latest updates</p><h2 id="company-updates">Intelligence is always evolving.</h2><p>Explore product announcements, research, platform improvements, and the future of Kova.</p><PublicAction to="/resources/updates" secondary>All Updates</PublicAction></div><div className="company-update-grid">{topics.map(([category, title, to]) => <Link key={category} to={to as never} className="company-update"><span>{category}</span><h3>{title}</h3><small>Explore topic</small></Link>)}</div><p className="company-news-link">Published changes: <Link to={"/company/news" as never}>KovaGPT news</Link></p></section>
        <section className="company-section" aria-labelledby="company-connect"><p className="company-kicker">Connect</p><h2 id="company-connect">Help us shape the future of intelligence.</h2><div className="company-connect-grid"><article><h3>Opportunities</h3><p>We're interested in connecting with curious, ambitious people who believe technology can expand what's possible.</p><PublicAction to="/company/careers" secondary>Get in Touch</PublicAction></article><article><h3>Partnerships</h3><p>Explore opportunities to build, innovate, and collaborate with Kova.</p><PublicAction to="/contact-support" secondary>Contact Us</PublicAction></article><article><h3>Support</h3><p>Have questions about Kova, developer tools, enterprise solutions, or our technology? We're here to help.</p><PublicAction to="/contact-support" secondary>Get Support</PublicAction></article></div></section>
        <section className="company-closing" aria-labelledby="company-closing"><NovaLogo decorative mark className="company-closing-mark" /><h2 id="company-closing">Intelligence for everyone.<br />Possibilities without limits.</h2><PublicAction to="/">Open KovaGPT</PublicAction></section>
        <div className="company-policy-links"><Link to={"/terms" as never}>Terms of Service</Link><Link to={"/privacy" as never}>Privacy Policy</Link><Link to={"/legal/cookies" as never}>Cookie Policy</Link><Link to={"/legal/acceptable-use" as never}>Acceptable Use Policy</Link><Link to={"/brand" as never}>Brand Guidelines</Link><a href="https://github.com/Blockigaming/KovaGPT">GitHub</a><button ref={privacyButton} type="button" onClick={() => { restoreFocus.current = true; setDraft(preferences); setVisible(true); setSettings(true); }}>Privacy Choices</button></div>
        {visible && <section className="company-cookie-notice" aria-labelledby="company-cookie-heading" onKeyDown={(event) => { if (event.key === "Escape") closeNotice(); }}><div className="company-cookie-header"><h2 id="company-cookie-heading" tabIndex={-1} ref={noticeHeading}>{settings ? "Cookie Settings" : "Cookie notice"}</h2><button type="button" onClick={closeNotice}>Close</button></div><p>We use essential cookies to keep Kova working securely and reliably. Optional cookies can help us understand usage, improve performance, and personalize your experience. You're in control of your preferences.</p><p className="company-cookie-note">Preferences are saved on this browser. This page does not enable optional trackers.</p><p className="company-cookie-note">Learn more in our <Link to={"/legal/cookies" as never}>Cookie Policy</Link>, <Link to={"/privacy" as never}>Privacy Policy</Link>, and <Link to={"/terms" as never}>Terms of Service</Link>.</p>{settings && <div className="company-cookie-options"><label><input type="checkbox" checked disabled /> Essential cookies (always on)</label><label><input type="checkbox" checked={draft.analytics} onChange={(event) => setDraft({ ...draft, analytics: event.currentTarget.checked })} /> Analytics cookies</label><label><input type="checkbox" checked={draft.personalization} onChange={(event) => setDraft({ ...draft, personalization: event.currentTarget.checked })} /> Personalization cookies</label></div>}{storageFailed && <p role="alert">Your browser blocked preference storage. No optional trackers have been enabled.</p>}<div className="company-cookie-actions"><button type="button" onClick={() => { setDraft(preferences); setSettings((value) => !value); }}>{settings ? "Back" : "Cookie Settings"}</button><button type="button" onClick={() => save(denied)}>Reject All</button>{settings ? <button type="button" className="company-cookie-primary" onClick={() => save(draft)}>Save choices</button> : <button type="button" className="company-cookie-primary" onClick={() => save({ analytics: true, personalization: true })}>Accept All Cookies</button>}</div></section>}
      </main>
    </PublicShell>
  );
}
