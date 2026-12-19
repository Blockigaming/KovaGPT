export function requestsChatBrowser(text: string): boolean;
export function chatBrowserDestination(text: string): URL | null;
export const CLOUD_BROWSER_DAILY_LIMIT_TITLE: string;
export const CLOUD_BROWSER_DAILY_LIMIT_DESCRIPTION: string;
export const CLOUD_BROWSER_DAILY_LIMIT_MESSAGE: string;
export const CLOUD_BROWSER_USAGE_HEADER: string;
export const MAX_BROWSER_EVIDENCE_BYTES: number;
export const CLOUD_BROWSER_RESUME_PROMPT: string;
export const CLOUD_BROWSER_RESUME_LINK_PROMPT: string;
export const chatBrowserReadLinkTool: {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: string;
      additionalProperties: boolean;
      properties: { linkId: { type: string } };
      required: string[];
    };
  };
};
export const chatBrowserReadControlTool: {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: string;
      additionalProperties: boolean;
      properties: { controlId: { type: string } };
      required: string[];
    };
  };
};
export function fitBrowserTurn(
  maxOutput: number,
  fits: (bytes: number, output: number) => boolean,
  resumed?: boolean,
): { bytes: number; output: number };
export function chatBrowserEvidence(
  url: URL,
  title: string,
  content: string,
  resumed?: boolean,
  links?: { id: string; label: string }[],
  controls?: { id: string; label: string }[],
  maxBytes?: number,
): string;
