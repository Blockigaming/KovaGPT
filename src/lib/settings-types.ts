// Lightweight persisted settings and navigation contract. Import this module
// from startup/runtime code so the settings UI can remain lazy.
import { DEFAULT_THEME, type ThemeColors, type ThemeMode } from "@/lib/theme";
import type { TimeFormatPreference } from "@/lib/time-format";
import { APPEARANCE_DEFAULTS } from "@/lib/appearance-preferences.mjs";

export type Mood = "neutral" | "friendly" | "professional" | "concise";

export type Settings = {
  interfaceColors?: Record<string, string>;
  interfaceFont?: "system" | "serif" | "mono";
  interfaceSize?: number;
  settingsNavigationWidth?: number;
  interfaceAccent?: string;
  displayName: string;
  email: string;
  extraFacts: string;
  customInstructions: string;
  mood: Mood;
  responseLength: "short" | "medium" | "long";
  responseFormat: "automatic" | "plain" | "markdown";
  responseTone: "direct" | "formal" | "conversational";
  readingSize: 16 | 18 | 20;
  readingWidth: 680 | 760 | 900;
  density: "comfortable" | "compact";
  inboxDensity?: "comfortable" | "compact";
  inboxShowPreview?: boolean;
  inboxUnreadFirst?: boolean;
  motion: "full" | "reduced";
  contrast?: "system" | "high";
  rememberAcross: boolean;
  automaticMemory?: boolean;
  webSearch: boolean;
  sendOnEnter: boolean;
  mode: ThemeMode;
  timeFormat: TimeFormatPreference;
  // Optional city-level context; never request browser coordinates automatically.
  locationEnabled?: boolean;
  locationCity?: string;
  // Notifications
  notifyEmail?: boolean;
  notifyProduct?: boolean;
  // Parental controls
  parentalMode?: boolean;
  // Deprecated local-only value retained so old device exports still import safely.
  // It is not exposed as an account- or provider-level training control.
  trainingOptOut?: boolean;
  // deprecated fields kept so old localStorage payloads still load
  preferredPronouns?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  language?: string;
  showTimestamps?: boolean;
  theme?: ThemeColors;
};

export const DEFAULT_SETTINGS: Settings = {
  displayName: "",
  email: "",
  extraFacts: "",
  customInstructions: "",
  mood: "neutral",
  responseLength: "medium",
  responseFormat: "automatic",
  responseTone: "direct",
  ...APPEARANCE_DEFAULTS,
  timeFormat: "system",
  rememberAcross: true,
  automaticMemory: true,
  webSearch: true,
  sendOnEnter: true,
  locationEnabled: false,
  locationCity: "",
  notifyEmail: true,
  notifyProduct: false,
  parentalMode: false,
  trainingOptOut: false,
  theme: DEFAULT_THEME,
};

export const SETTINGS_SECTIONS = {
  profile: "personalization",
  voice: "voice",
  appearance: "appearance",
  responses: "general",
  general: "general",
  notifications: "notifications",
  connections: "linked",
  "cloud-browser": "cloud-browser",
  privacy: "data",
  data: "data",
  archived: "data",
  usage: "usage",
  billing: "billing",
  memory: "memory",
  personalization: "memory",
  security: "security",
  storage: "storage",
  shortcuts: "shortcuts",
  email: "email",
  parental: "parental",
  report: "report",
  help: "help",
  about: "about",
  location: "location",
  family: "family",
  logout: "logout",
} as const;

export function settingsTabForSection(section: string) {
  return Object.hasOwn(SETTINGS_SECTIONS, section)
    ? SETTINGS_SECTIONS[section as keyof typeof SETTINGS_SECTIONS]
    : "general";
}

export function settingsSectionForTab(tab?: string) {
  return Object.entries(SETTINGS_SECTIONS).find(([, value]) => value === tab)?.[0] ?? "responses";
}
