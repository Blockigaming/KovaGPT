import { getConnectionColors } from "./connection-colors";
import { getConnectorPageProfile } from "./connector-page-profiles";
import { getPluginReview } from "./plugin-review-catalog";

type Examples = readonly [string, string, string];
type Policies = { privacy: string; terms: string };
type Skill = { name: string; description: string };
type Presentation = Policies &
  ReturnType<typeof getConnectionColors> & {
    prompts: Examples;
    skills: Skill[];
    website?: string;
    version?: string;
  };

const google = {
  privacy: "https://policies.google.com/privacy",
  terms: "https://policies.google.com/terms",
};
const microsoft = {
  privacy: "https://www.microsoft.com/en-US/privacy/privacystatement",
  terms: "https://www.microsoft.com/en-US/servicesagreement",
};

// Provider pages only. No credentials, account data, or runtime URLs belong in examples.
const providers: Readonly<
  Record<
    string,
    {
      read: string;
      policies: Policies;
      prompts: Examples;
    }
  >
> = {
  box: {
    read: "File search",
    policies: {
      privacy: "https://www.box.com/legal/privacypolicy",
      terms: "https://www.box.com/legal/termsofservice",
    },
    prompts: [
      "Find our supplier onboarding checklist and give me a link to the file.",
      "Look for files about the summer launch. Group the results by topic using their descriptions.",
      "Find the brand guidelines and list any matching logo files alongside them.",
    ],
  },
  calendly: {
    read: "Upcoming meetings",
    policies: {
      privacy: "https://calendly.com/legal/privacy-notice",
      terms: "https://calendly.com/legal/customer-terms-conditions",
    },
    prompts: [
      "Show my next product walkthroughs in chronological order and flag any that overlap.",
      "List my upcoming interviews and suggest a short checklist for each one.",
      "Find my next intro call and help me plan a five-minute opening.",
    ],
  },
  canva: {
    read: "Design search",
    policies: {
      privacy: "https://www.canva.com/policies/privacy-policy/",
      terms: "https://www.canva.com/policies/terms-of-use/",
    },
    prompts: [
      "Find designs with Spring Campaign in the title and group them by format where possible.",
      "Look up the summer sale posters and suggest three new headlines for the next version.",
      "Find our newsletter designs and suggest a naming convention for future editions.",
    ],
  },
  etoro: {
    read: "Portfolio summary",
    policies: {
      privacy: "https://www.etoro.com/customer-service/privacy/",
      terms: "https://www.etoro.com/customer-service/terms-conditions/",
    },
    prompts: [
      "Summarize the reported value, cash balance and unrealized gain or loss in my portfolio.",
      "What share of my reported portfolio value is held in cash?",
      "Explain the difference between my current portfolio value and unrealized profit or loss.",
    ],
  },
  excalidraw: {
    read: "Diagram import",
    policies: {
      privacy: "https://plus.excalidraw.com/privacy-policy",
      terms: "https://plus.excalidraw.com/terms-of-service",
    },
    prompts: [
      "Review my attached onboarding flow and point out any steps that lead to a dead end.",
      "Suggest simpler labels for the decision points in this Excalidraw scene.",
      "Turn my attached system diagram into a short walkthrough for a new teammate.",
    ],
  },
  figma: {
    read: "Design file details",
    policies: {
      privacy: "https://www.figma.com/legal/privacy/",
      terms: "https://www.figma.com/legal/tos/",
    },
    prompts: [
      "Look up the file name and last edit time for this design link: [Figma URL].",
      "Compare the file details for [first link] and [second link]. Which changed more recently?",
      "Help me draft a comment about keyboard navigation for this design: [Figma URL].",
    ],
  },
  gamma: {
    read: "Presentations and documents",
    policies: {
      privacy: "https://gamma.app/privacy",
      terms: "https://gamma.app/terms",
    },
    prompts: [
      "Find the quarterly planning presentation and share links to the closest matches.",
      "List my recent decks and group them by topic based on their titles.",
      "Check whether the presentation with generation ID [ID] has finished.",
    ],
  },
  github: {
    read: "Repository search",
    policies: {
      privacy:
        "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement",
      terms: "https://docs.github.com/en/site-policy/github-terms/github-terms-of-service",
    },
    prompts: [
      "Find open issues about signing in and group them by the symptoms people reported.",
      "Review the changes in [pull request] and flag anything that needs a regression test.",
      "Read the README in [repository] and turn the setup instructions into a quick checklist.",
    ],
  },
  gmail: {
    read: "Email search",
    policies: google,
    prompts: [
      "Find the latest email about the project kickoff and pull out the date, agenda and next steps.",
      "Summarize the most recent replies in the launch thread. Which questions are still open?",
      "Find my booking confirmation and draft a short reply asking about early check-in. Leave it unsent.",
    ],
  },
  "google-calendar": {
    read: "Calendar events",
    policies: google,
    prompts: [
      "Check tomorrow’s calendar and find two uninterrupted hours for focused work.",
      "Summarize my meetings for the rest of the week and flag scheduling conflicts.",
      "When is the next design review? Help me prepare a short agenda based on the invitation.",
    ],
  },
  "google-bigquery": {
    read: "Dataset locations",
    policies: google,
    prompts: [
      "List the datasets in [project ID] and group them by location.",
      "Find datasets with analytics in the name in [project ID] and show their regions.",
      "Compare dataset names across [first project ID] and [second project ID]. Which appear in both?",
    ],
  },
  "google-docs": {
    read: "Documents",
    policies: google,
    prompts: [
      "Turn the project brief I paste here into a one-page outline for Google Docs.",
      "Help me organize these notes into a Google Docs meeting recap with decisions and owners.",
      "Draft a feedback checklist I can share with reviewers in Google Docs.",
    ],
  },
  "google-drive": {
    read: "Google Drive",
    policies: google,
    prompts: [
      "Find my latest Q4 board deck and write a 10-bullet executive recap with the three biggest risks and next steps.",
      "Use the brand guidelines in my Drive to rewrite this product brief. Keep the facts intact.",
      "Find the launch plan and turn its deliverables, deadlines and open questions into a client update.",
    ],
  },
  "hyperframes-heygen": {
    read: "Render status",
    policies: {
      privacy: "https://hyperframes.heygen.com/privacy",
      terms: "https://www.heygen.com/terms",
    },
    prompts: [
      "List my recent video renders and flag any that are still processing.",
      "Find renders with product demo in the title and summarize their status.",
      "Check render [ID] and explain what its current status means.",
    ],
  },
  "interactive-brokers": {
    read: "Activity Flex positions",
    policies: {
      privacy: "https://www.interactivebrokers.com/en/accounts/legalDocuments/privacy.php",
      terms:
        "https://www.interactivebrokers.com/en/accounts/forms-and-disclosures-client-agreements.php",
    },
    prompts: [
      "Group open positions in my Activity Flex report by currency and show each symbol and quantity.",
      "List symbols from the report that have negative quantities and explain what that means.",
      "Turn my open positions into a table sorted alphabetically by symbol.",
    ],
  },
  linear: {
    read: "Issue search",
    policies: {
      privacy: "https://linear.app/privacy",
      terms: "https://linear.app/terms",
    },
    prompts: [
      "Find issues with password recovery in the title and flag potential duplicates.",
      "Look up issues mentioning onboarding and group the titles by the part of the flow they describe.",
      "Search for mobile layout issues and draft a QA checklist from the matching titles.",
    ],
  },
  meltwater: {
    read: "Saved media searches",
    policies: {
      privacy: "https://www.meltwater.com/en/privacy",
      terms: "https://www.meltwater.com/en/product-specific-terms",
    },
    prompts: [
      "Find saved searches for our product launch and list the links I can open.",
      "Show my recent media searches and flag names that might refer to the same campaign.",
      "Look up our brand searches and suggest a Boolean query to track new mentions.",
    ],
  },
  "ms-teams": {
    read: "Teams and chats",
    policies: microsoft,
    prompts: [
      "Find chats about the rollout schedule and summarize the dates everyone agreed on.",
      "List the teams I’ve joined and show which names mention operations.",
      "Find recent messages about the design review and draft a reply to any open questions.",
    ],
  },
  mixpanel: {
    read: "Cohort sizes",
    policies: {
      privacy: "https://mixpanel.com/legal/privacy-policy/",
      terms: "https://mixpanel.com/legal/terms-of-use/",
    },
    prompts: [
      "Find the trial user cohorts and compare their current counts.",
      "List recent cohorts in this project, largest first.",
      "Which cohorts mention retention? Show each name and its aggregate count.",
    ],
  },
  notion: {
    read: "Pages and notes",
    policies: {
      privacy: "https://www.notion.com/trust/privacy-policy",
      terms: "https://app.notion.com/p/28ffdd083dc3473e9c2da6ec011b58ac",
    },
    prompts: [
      "Find our shared roadmap and turn the next milestones into a weekly status update.",
      "Read the onboarding page and build a first-day checklist for a new teammate.",
      "Find the latest planning notes and pull out decisions, owners and unresolved questions.",
    ],
  },
  onedrive: {
    read: "Cloud file search",
    policies: microsoft,
    prompts: [
      "Find the latest budget spreadsheet and list any other versions with similar names.",
      "Look up the launch folder and share the matching file links.",
      "Find files named proposal and suggest a clearer naming scheme for future drafts.",
    ],
  },
  outlook: {
    read: "Mail search",
    policies: microsoft,
    prompts: [
      "Find the email with the meeting agenda and list anything I need to prepare.",
      "Search my mail for the latest travel confirmation and pull out the dates.",
      "Find the thread about the revised budget and draft a short follow-up for me to review.",
    ],
  },
  "outlook-calendar": {
    read: "Default calendar",
    policies: microsoft,
    prompts: [
      "Find events that start with Operations Review and show their scheduled times.",
      "List calendar events beginning with Interview and put them in date order.",
      "Find events titled Project Kickoff and show the start and end time for each one.",
    ],
  },
  salesforce: {
    read: "Customer records",
    policies: {
      privacy: "https://www.salesforce.com/company/legal/privacy/",
      terms: "https://www.salesforce.com/company/legal/customer-agreements/",
    },
    prompts: [
      "Find opportunities matching renewal and summarize the records I can access.",
      "Look for accounts named [company] and help me spot possible duplicates.",
      "Find contacts matching [name] and list the details available for each match.",
    ],
  },
  "sp-global": {
    read: "Capital IQ company matching",
    policies: {
      privacy: "https://www.spglobal.com/en/privacy/privacy-policy-english",
      terms: "https://www.spglobal.com/en/terms-of-use",
    },
    prompts: [
      "Find Microsoft in Capital IQ and show the industry and country on its record.",
      "Compare the industries and countries reported for [company A] and [company B].",
      "Match [company name] to a Capital IQ record and flag any ambiguous results.",
    ],
  },
  sharepoint: {
    read: "Site search",
    policies: microsoft,
    prompts: [
      "Find the operations site and give me a link I can share with my team.",
      "Look for sites matching onboarding and group the results by department where possible.",
      "Find the project sites that mention [client name] and list their names and links.",
    ],
  },
  stripe: {
    read: "Payment status",
    policies: {
      privacy: "https://stripe.com/privacy",
      terms: "https://stripe.com/legal/ssa",
    },
    prompts: [
      "Group my recent charges by status and total the successful payments in each currency.",
      "Check charge [charge ID] and explain its status in plain language.",
      "List recent unsuccessful charges and show the amount and currency for each.",
    ],
  },
  vercel: {
    read: "Deployments",
    policies: {
      privacy: "https://vercel.com/legal/privacy-notice",
      terms: "https://vercel.com/legal/terms",
    },
    prompts: [
      "Review recent deployments for my team and flag any that failed or are still building.",
      "Show the latest deployment status for [project ID] and link to the result if available.",
      "Group the most recent deployments by project and summarize which ones are ready.",
    ],
  },
  webull: {
    read: "Authorized accounts",
    policies: {
      privacy: "https://www.webull.com/privacy",
      terms: "https://www.webull.com/protocol/webull_terms_of_service",
    },
    prompts: [
      "List the account types my linked OpenAPI app can access, without showing account numbers.",
      "Check which account types are available and explain what their labels mean.",
      "Group authorized accounts by type and show only the count for each group.",
    ],
  },
  wix: {
    read: "Site details",
    policies: {
      privacy: "https://www.wix.com/about/privacy",
      terms: "https://www.wix.com/about/terms-of-use",
    },
    prompts: [
      "Check my site’s current business name and locale and explain the language setting.",
      "Use the business name on my site to draft three short homepage headlines.",
      "Compare my current site locale with [target locale] and list any changes to consider.",
    ],
  },
  "custom-mcp": {
    read: "Approved server queries",
    policies: {
      privacy: "https://kovagpt.com/privacy",
      terms: "https://kovagpt.com/terms",
    },
    prompts: [
      "Ask the approved read tool on my server about [topic] and summarize the response.",
      "Run the read-only query [query] and organize the result into a short table.",
      "Look up [item] using my authorized server and flag any missing details.",
    ],
  },
  granola: {
    read: "Meeting notes",
    policies: {
      privacy: "https://docs.granola.ai/help-center/policies/privacy-policy",
      terms: "https://docs.granola.ai/help-center/policies/terms-of-service/user-terms-of-service",
    },
    prompts: [
      "Find the meeting note for our roadmap review and tell me when it took place.",
      "List recent meeting titles and dates in chronological order.",
      "Look for notes with planning in the title and group the meetings by week.",
    ],
  },
  tana: {
    read: "Workspace search",
    policies: {
      privacy: "https://tana.inc/privacy",
      terms: "https://tana.inc/terms",
    },
    prompts: [
      "Find my workshop notes and group the matching items by topic.",
      "Search my workspace for launch tasks and turn the results into a checklist.",
      "Look up items that mention [project name] and flag any unanswered questions.",
    ],
  },
  slack: {
    read: "Conversation search",
    policies: {
      privacy: "https://slack.com/trust/privacy/privacy-policy",
      terms: "https://slack.com/terms-of-service/user",
    },
    prompts: [
      "Find the thread about our release checklist and summarize any unresolved blockers.",
      "Search recent messages for feedback on the new dashboard and group it by theme.",
      "Find the discussion about Friday’s demo and draft a short update for the channel.",
    ],
  },
  plaid: {
    read: "Balances and transactions",
    policies: {
      privacy: "https://plaid.com/legal/",
      terms: "https://plaid.com/legal/terms-of-use/",
    },
    prompts: [
      "Group recent transactions from my selected accounts by merchant and show the totals.",
      "Find charges that look like recurring subscriptions and list how often they appear.",
      "Summarize my available balances by account without including account numbers.",
    ],
  },
  oura: {
    read: "Health trends",
    policies: {
      privacy: "https://ouraring.com/privacy-policy",
      terms: "https://ouraring.com/terms-and-conditions",
    },
    prompts: [
      "Summarize the sleep trends I shared this week and flag any days with missing data.",
      "Compare my weekday and weekend sleep duration using the available Oura data.",
      "Show my recent activity trend and point out the most and least active days.",
    ],
  },
  "apple-health": {
    read: "iPhone activity",
    policies: {
      privacy: "https://www.apple.com/legal/privacy/en-ww/",
      terms: "https://www.apple.com/legal/internet-services/terms/site.html",
    },
    prompts: [
      "Turn the Apple Health step totals I share here into a weekly summary.",
      "Compare the weekday and weekend activity in my pasted Apple Health report.",
      "Help me make a simple walking log from these daily step counts.",
    ],
  },
  "android-health-connect": {
    read: "Android health trends",
    policies: google,
    prompts: [
      "Summarize the daily steps I share from Health Connect and calculate my weekly average.",
      "Organize these Health Connect sleep totals by date and flag any missing days.",
      "Compare the two weeks of activity in the Health Connect summary I paste here.",
    ],
  },
};

// Present only capabilities the Kova adapter implements. This never grants access.
export function getConnectionPresentation(id: string): Presentation {
  const review = getPluginReview(id);
  const profile = getConnectorPageProfile(id);
  if (!review || !profile || !Object.hasOwn(providers, id)) {
    throw new Error("Unknown connection presentation");
  }
  const { read, policies, prompts } = providers[id];
  const skills: Skill[] = [];
  if (profile.read.length) {
    skills.push({ name: read, description: profile.read.join(" ") });
    // Drive's export adapter reads these formats. It does not edit them or manage comments.
    if (id === "google-drive") {
      skills.push(
        { name: "Google Docs", description: "Read and summarize document text with Plus or Pro." },
        { name: "Google Sheets", description: "Review spreadsheet data exported as CSV." },
        { name: "Google Slides", description: "Summarize the text in slide decks." },
      );
    }
  }
  if (profile.write.length) {
    skills.push({
      name: id === "google-drive" ? "Drive folders" : "Optional actions",
      description: profile.write.join(" "),
    });
  }
  const { domain } = review.connector;
  return {
    ...getConnectionColors(id),
    ...policies,
    prompts,
    skills,
    website: /^[a-z0-9.-]+\.[a-z]{2,}$/u.test(domain) ? `https://${domain}/` : undefined,
  };
}
