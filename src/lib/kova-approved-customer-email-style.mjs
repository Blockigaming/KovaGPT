// Presentation only. Preserve links, content, provider placeholders, and delivery behavior.
const CHAT_FONT =
  "-apple-system, BlinkMacSystemFont, ui-sans-serif, system-ui, 'Segoe UI', sans-serif";
const BRAND = `font-family:${CHAT_FONT}!important;font-weight:400!important;letter-spacing:-.002em!important;`;
const HEADING = `font-family:${CHAT_FONT}!important;font-size:28px!important;font-weight:400!important;line-height:36px!important;letter-spacing:-.002em!important;`;

function replaceCount(html, pattern, replacement, expected) {
  let count = 0;
  const result = html.replace(pattern, (...args) => {
    count += 1;
    return replacement(...args);
  });
  if (count !== expected) throw new Error("approved_email_template_shape_changed");
  return result;
}

function headingStyle(style) {
  return (
    HEADING +
    style.replace(
      /(?:^|(?<=;))\s*(?:font(?:-size|-family|-weight)?|line-height|letter-spacing)\s*:[^;]*;?/gu,
      "",
    )
  );
}

function styleHeading(html) {
  return replaceCount(
    html,
    /(<h1\b[^>]*\bstyle=")([^"]*)(")/gu,
    (_match, start, style, end) => start + headingStyle(style) + end,
    1,
  );
}

function styleBrand(html, expected) {
  return replaceCount(
    html,
    /(<(td|div|p)\b[^>]*\bstyle=")([^"]*)("[^>]*>\s*KovaGPT(?:\s*· Account security|\s*(?:&copy;|©) 2026)?\s*<\/\2>)/gu,
    (_match, start, _tag, style, end) => start + BRAND + style + end,
    expected,
  );
}

const HOSTED_ACTIONS = Object.freeze({
  "confirm-sign-up": true,
  "magic-link-or-otp": true,
  "reset-password": true,
  "password-changed": false,
  "sign-in-method-linked": false,
  "mfa-method-added": false,
  "mfa-method-removed": false,
});

export const APPROVED_HOSTED_EMAIL_SLUGS = Object.freeze(Object.keys(HOSTED_ACTIONS));

/** Only the seven reviewed hosted templates, with fail-closed shape checks. */
export function styleApprovedHostedEmail(slug, html) {
  if (!Object.hasOwn(HOSTED_ACTIONS, slug) || typeof html !== "string")
    throw new Error("approved_email_template_unsupported");
  let result = styleHeading(styleBrand(html, 4));
  const hasAction = HOSTED_ACTIONS[slug];
  result = replaceCount(
    result,
    /(<td\b[^>]*bgcolor="#181818"[^>]*style=")([^"]*)(")/gu,
    (_match, start, style, end) =>
      start + style.replace("border-radius:10px", "border-radius:999px") + end,
    hasAction ? 1 : 0,
  );
  result = replaceCount(
    result,
    /(<a\b[^>]*style=")([^"]*\bpadding:[^"]*border-radius:10px[^"]*)(")/gu,
    (_match, start, style, end) =>
      start + style.replace("border-radius:10px", "border-radius:999px") + end,
    hasAction ? 1 : 0,
  );
  return replaceCount(
    result,
    /(<td\b[^>]*bgcolor="#ededed"[^>]*style=")([^"]*border-radius:12px[^"]*)(")/gu,
    (_match, start, style, end) =>
      start + style.replace("border-radius:12px", "border-radius:16px") + end,
    1,
  );
}

/** Newly composed invitations retain the already-approved pill action. */
export function styleApprovedTeamInvitation(html) {
  return styleHeading(styleBrand(html, 1));
}

/** Scoped to the three approved deletion notices, not old authentication payloads. */
export function styleApprovedAccountDeletionEmail(html) {
  let result = styleHeading(styleBrand(html, 1));
  result = replaceCount(
    result,
    /(<td class="kova-detail" style=")([^"]*border-radius:12px[^"]*)(")/gu,
    (_match, start, style, end) =>
      start + style.replace("border-radius:12px", "border-radius:16px") + end,
    1,
  );
  return replaceCount(
    result,
    /(<a class="kova-button"[^>]*style=")([^"]*border-radius:10px[^"]*)(")/gu,
    (_match, start, style, end) =>
      start + style.replace("border-radius:10px", "border-radius:999px") + end,
    1,
  );
}
