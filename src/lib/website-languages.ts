import { SUPPORTED_LOCALES, translations, RTL_LOCALES, type SupportedLocale } from "./locales";

const LANGUAGE_INFO: Record<
  SupportedLocale,
  { name: string; native: string; path: string; glyph: string }
> = {
  en: { name: "English", native: "English", path: "/", glyph: "Aa" },
  es: { name: "Spanish", native: "Español", path: "/es-ES", glyph: "Aa" },
  fr: { name: "French", native: "Français", path: "/fr-FR", glyph: "Aa" },
  de: { name: "German", native: "Deutsch", path: "/de-DE", glyph: "Aa" },
  "pt-BR": {
    name: "Portuguese (Brazil)",
    native: "Português (Brasil)",
    path: "/pt-BR",
    glyph: "Aa",
  },
  ja: { name: "Japanese", native: "日本語", path: "/ja-JP", glyph: "あ" },
  ko: { name: "Korean", native: "한국어", path: "/ko-KR", glyph: "한" },
  ar: { name: "Arabic", native: "العربية", path: "/ar", glyph: "أب" },
};

export const WEBSITE_LANGUAGES = SUPPORTED_LOCALES.map((code) => ({
  code,
  ...LANGUAGE_INFO[code],
  ...translations[code],
  direction: RTL_LOCALES.has(code) ? ("rtl" as const) : ("ltr" as const),
}));
