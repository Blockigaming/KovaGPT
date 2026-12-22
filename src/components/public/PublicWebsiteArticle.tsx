import { EtoroShowcase } from "./EtoroShowcase";
import { AppleHealthShowcase } from "./AppleHealthShowcase";
import { AndroidHealthShowcase } from "./AndroidHealthShowcase";
import { SlackShowcase } from "./SlackShowcase";
import { OneDriveShowcase } from "./OneDriveShowcase";
import { OutlookCalendarShowcase } from "./OutlookCalendarShowcase";
import { OutlookShowcase } from "./OutlookShowcase";
import { SharePointShowcase } from "./SharePointShowcase";
import { TeamsShowcase } from "./TeamsShowcase";
import { LinearShowcase } from "./LinearShowcase";
import { NotionShowcase } from "./NotionShowcase";
import { CalendarShowcase } from "./CalendarShowcase";
import { GmailShowcase } from "./GmailShowcase";
import { DriveShowcase } from "./DriveShowcase";
import { GitHubShowcase } from "./GitHubShowcase";
import { MobileShowcase } from "./MobileShowcase";
import { SecurityShowcase } from "./SecurityShowcase";
import "./public-website.css";
import { ChatShowcase } from "./ChatShowcase";
import { ThinkingShowcase } from "./ThinkingShowcase";
import { CreateImagesShowcase } from "./CreateImagesShowcase";
import { FilesShowcase } from "./FilesShowcase";
import { ProjectsShowcase } from "./ProjectsShowcase";
import { LibraryShowcase } from "./LibraryShowcase";
import { PersonalizationShowcase } from "./PersonalizationShowcase";
import { MemoryShowcase } from "./MemoryShowcase";
import { PublicTryKova } from "./PublicTryKova";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { DeveloperServiceStatus } from "@/components/DeveloperServiceStatus";
import { PhonePageOutline } from "./PhonePageOutline";
import { LegalDirectory } from "./LegalDirectory";
import { FeaturesDirectory } from "./FeaturesDirectory";
import { PublicFaqDirectory } from "./PublicFaqDirectory";
import { SupportedCountries } from "./SupportedCountries";
import { SupportedLanguages } from "./SupportedLanguages";
import { ContactDirectory } from "./ContactDirectory";
import { PublicShell } from "./PublicShell";
import type { WebsitePage } from "@/lib/public-website-catalog.mjs";

export function PublicWebsiteArticle({
  item,
  children,
}: {
  item: WebsitePage;
  children?: ReactNode;
}) {
  if (item.path === "/connections/etoro") return <EtoroShowcase />;
  if (item.path === "/connections/apple-health") return <AppleHealthShowcase />;
  if (item.path === "/connections/android-health-connect") return <AndroidHealthShowcase />;
  if (item.path === "/connections/slack") return <SlackShowcase />;
  if (item.path === "/connections/onedrive") return <OneDriveShowcase />;
  if (item.path === "/connections/outlook-calendar") return <OutlookCalendarShowcase />;
  if (item.path === "/connections/outlook") return <OutlookShowcase />;
  if (item.path === "/connections/sharepoint") return <SharePointShowcase />;
  if (item.path === "/connections/microsoft-teams") return <TeamsShowcase />;
  if (item.path === "/connections/linear") return <LinearShowcase />;
  if (item.path === "/connections/notion") return <NotionShowcase />;
  if (item.path === "/connections/google-calendar") return <CalendarShowcase />;
  if (item.path === "/connections/gmail") return <GmailShowcase />;
  if (item.path === "/connections/google-drive") return <DriveShowcase />;
  if (item.path === "/connections/github") return <GitHubShowcase />;
  if (item.path === "/features/mobile") return <MobileShowcase />;
  if (item.path === "/features/security") return <SecurityShowcase />;
  if (item.path === "/features/chat") return <ChatShowcase item={item} />;
  if (item.path === "/features/reasoning") return <ThinkingShowcase />;
  if (item.path === "/features/images") return <CreateImagesShowcase />;
  if (item.path === "/features/files") return <FilesShowcase />;
  if (item.path === "/features/projects") return <ProjectsShowcase />;
  if (item.path === "/features/library") return <LibraryShowcase />;
  if (item.path === "/features/personalization") return <PersonalizationShowcase />;
  if (item.path === "/features/memory") return <MemoryShowcase />;
  if (item.path === "/legal") return <LegalDirectory item={item} />;
  if (item.path === "/features") return <FeaturesDirectory item={item} />;
  if (item.path === "/resources/faq") return <PublicFaqDirectory />;
  if (item.path === "/resources/supported-countries") return <SupportedCountries />;
  if (item.path === "/resources/supported-languages") return <SupportedLanguages />;
  if (item.path === "/contact") return <ContactDirectory />;
  const category = item.path.split("/")[1];
  const isSearch = item.path === "/features/search";
  return (
    <PublicShell>
      <main
        id="main-content"
        tabIndex={-1}
        data-legal-guidance={category === "legal" ? "" : undefined}
        data-public-feature={item.path === "/features/chat" ? "chat" : undefined}
        className={`public-website public-website-article${isSearch ? " public-search-article" : ""}`}
      >
        <nav className="public-website-breadcrumb" aria-label="Breadcrumb">
          <Link to="/">KovaGPT</Link>
          <span aria-hidden="true"> / </span>
          {category === "developers" && (
            <>
              <Link to="/developers">Developers</Link>
              <span aria-hidden="true"> / </span>
              <Link to="/developers/$docSlug" params={{ docSlug: "docs" }}>
                Documentation
              </Link>
              <span aria-hidden="true"> / </span>
            </>
          )}
          <span aria-current="page">{item.title}</span>
        </nav>
        {item.path !== "/features/chat" && (
          <p className="public-article-label">
            {category === "help"
              ? "Help Center"
              : category === "developers"
                ? "Developers"
                : category === "connections"
                  ? "Connections"
                  : "KovaGPT"}
          </p>
        )}
        <h1>{item.title}</h1>
        <p className="public-article-lede">{item.description}</p>
        {item.availability && <p className="public-availability">{item.availability}</p>}
        {item.review && <p className="public-availability">{item.review}</p>}
        {item.path === "/developers/status" && <DeveloperServiceStatus />}
        {isSearch && <PublicTryKova search />}
        {!isSearch && <PhonePageOutline sections={item.sections} />}
        <div className="public-article-body">
          <div>
            {item.sections.map((section, index) => (
              <section key={section.title} id={`section-${index + 1}`} tabIndex={-1}>
                <h2>{section.title}</h2>
                <p>{section.body}</p>
                {section.points.length > 0 && (
                  <ul>
                    {section.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
          {!isSearch && (
            <aside aria-label="On this page">
              <h2>On this page</h2>
              {item.sections.map((section, index) => (
                <a key={section.title} href={`#section-${index + 1}`}>
                  {section.title}
                </a>
              ))}
            </aside>
          )}
        </div>
        {children}
        {!!item.sources?.length && (
          <section aria-label="Source changes">
            <h2>Source commits</h2>
            <ul>
              {item.sources.map((source) => (
                <li key={source.href}>
                  <a className="inline-flex min-h-11 items-center underline" href={source.href}>
                    {source.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {item.related.length > 0 && (
          <section aria-label="Continue exploring" className="public-directory-links">
            {item.related.map((related, index) => (
              <Link
                key={related.to}
                to={related.to as never}
                data-public-primary={index === 0 ? "" : undefined}
                className="min-h-11"
              >
                <strong>{related.label}</strong>
                <span>Continue →</span>
              </Link>
            ))}
          </section>
        )}
      </main>
    </PublicShell>
  );
}
