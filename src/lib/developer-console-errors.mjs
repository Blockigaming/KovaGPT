// The developer API answers errors with a code and a message that is only the code with spaces
// ("developer storage unavailable"). The console shows people a plain sentence instead.
const CONSOLE_ERROR_TEXT = {
  developer_storage_unavailable:
    "Your developer workspace could not be loaded right now. Try again in a few minutes.",
  developer_unavailable: "The developer console is not available right now. Try again soon.",
  developer_account_unavailable: "That credit account could not be found. Reload and try again.",
  developer_change_unavailable: "That change could not be saved right now. Try again soon.",
  developer_platform_disabled: "The developer platform is not turned on yet.",
  developer_auth_unavailable: "Sign-in could not be checked right now. Try again soon.",
  developer_unauthorized: "Sign in again to use the developer console.",
  developer_scope_required: "This key does not have permission for that action.",
  developer_input_invalid: "Check the values you entered and try again.",
  developer_operation_invalid: "That action is not available here.",
  developer_page_invalid: "That page of limits could not be shown. Go back to page 1.",
  developer_origin_invalid: "Reload the developer console and try again.",
  developer_json_required: "Reload the developer console and try again.",
  developer_rate_limit: "Too many changes in a short time. Wait a moment and try again.",
  developer_pricing_unavailable: "Prices could not be loaded right now. Try again soon.",
  cross_site_request_blocked: "Reload the developer console and try again.",
};

/**
 * @param {unknown} body parsed JSON from the developer console API, or null
 * @param {string} fallback sentence to show when nothing better is known
 */
export function developerConsoleErrorText(body, fallback) {
  const error = body && typeof body === "object" ? /** @type {any} */ (body).error : undefined;
  const code =
    typeof error === "string" ? error : typeof error?.code === "string" ? error.code : "";
  if (code && Object.hasOwn(CONSOLE_ERROR_TEXT, code)) return CONSOLE_ERROR_TEXT[code];
  const message = typeof error?.message === "string" ? error.message.trim() : "";
  // A message that is only the code spelled out tells people nothing new.
  if (message && message !== code.replaceAll("_", " ")) return message;
  return fallback;
}
