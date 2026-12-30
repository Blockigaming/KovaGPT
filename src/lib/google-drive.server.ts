// Drive and Docs share a Google account, but Docs discovery must not expose unrelated files.
import { readResponseBytesBounded } from "./endpoint-reliability.mjs";
import { GOOGLE_DOCS_MIME_TYPE } from "./google-oauth.server";
import { googleDriveFileId } from "./google-account-policy.mjs";

const DRIVE_FILES = "https://www.googleapis.com/drive/v3/files";
const DOCUMENTS = "https://docs.googleapis.com/v1/documents";

type DriveReadOptions = { docsAllowed: boolean; docsOnly?: boolean };

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink?: string;
  size?: string;
  owners?: Array<{ displayName?: string }>;
};

async function providerFetch(token: string, url: string, body?: object) {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body && { "Content-Type": "application/json" }),
    },
    ...(body && { method: "POST", body: JSON.stringify(body) }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`google_file_request_failed_${response.status}`);
  }
  return response;
}

async function providerJson<T>(token: string, url: string, body?: object): Promise<T> {
  const response = await providerFetch(token, url, body);
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(
      await readResponseBytesBounded(response, 512 * 1024),
    ),
  );
}

export async function searchDriveFiles(
  token: string,
  query: string,
  limit: number,
  {
    docsAllowed,
    docsOnly = false,
    includeOwner = false,
  }: DriveReadOptions & { includeOwner?: boolean },
) {
  if (docsOnly && !docsAllowed) throw new Error("docs_plan_required");
  const clauses = ["trashed=false"];
  if (query) clauses.push(`name contains '${query.replace(/[\\']/gu, "\\$&")}'`);
  if (docsOnly || !docsAllowed)
    clauses.push(`mimeType ${docsOnly ? "=" : "!="} '${GOOGLE_DOCS_MIME_TYPE}'`);
  const max = Number.isSafeInteger(limit) ? Math.max(1, Math.min(25, limit)) : 10;
  const params = new URLSearchParams({
    q: clauses.join(" and "),
    pageSize: String(max),
    fields: `files(id,name,mimeType,modifiedTime,webViewLink,size${includeOwner ? ",owners(displayName)" : ""})`,
    orderBy: "modifiedTime desc",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const result = await providerJson<{ files?: DriveFile[] }>(token, `${DRIVE_FILES}?${params}`);
  return (result.files ?? [])
    .filter(
      (file) =>
        typeof file.mimeType === "string" &&
        (file.mimeType === GOOGLE_DOCS_MIME_TYPE ? docsAllowed : !docsOnly),
    )
    .slice(0, max);
}

// Stop downloading as soon as the inline preview is full. A rejected export is a failure,
// never a successfully read empty document.
async function readPreview(response: Response, limit: number) {
  if (!response.body) throw new Error("missing_google_file_body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length <= limit) {
      const { done, value } = await reader.read();
      if (done) {
        text += decoder.decode();
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const end = text.length > limit && /[\uD800-\uDBFF]/u.test(text[limit - 1]) ? limit - 1 : limit;
  return { content: text.slice(0, end), truncated: text.length > limit };
}

export async function readDriveFile(
  token: string,
  file: unknown,
  limit: number,
  { docsAllowed, docsOnly = false }: DriveReadOptions,
) {
  const id = googleDriveFileId(file);
  if (!id) return { error: "invalid_file_id" } as const;
  if (docsOnly && !docsAllowed) return { error: "docs_plan_required" } as const;
  const url = `${DRIVE_FILES}/${id}`;
  const meta = await providerJson<DriveFile>(
    token,
    `${url}?supportsAllDrives=true&fields=id,name,mimeType,webViewLink`,
  );
  if (meta.id !== id || !meta.mimeType) throw new Error("invalid_drive_metadata");
  const mt = meta.mimeType;
  if (mt === GOOGLE_DOCS_MIME_TYPE && !docsAllowed) return { error: "docs_plan_required" } as const;
  if (mt !== GOOGLE_DOCS_MIME_TYPE && docsOnly) return { error: "not_a_google_doc" } as const;
  const result = { id, name: meta.name, mimeType: mt, link: meta.webViewLink };
  let download: string;
  if (mt.startsWith("application/vnd.google-apps.")) {
    const exportMime = mt === "application/vnd.google-apps.spreadsheet" ? "text/csv" : "text/plain";
    download = `${url}/export?mimeType=${encodeURIComponent(exportMime)}`;
  } else if (mt.startsWith("text/") || mt === "application/json") {
    download = `${url}?alt=media&supportsAllDrives=true`;
  } else {
    return { ...result, content: `(Binary file: ${mt}. Cannot preview inline.)`, truncated: false };
  }
  return { ...result, ...(await readPreview(await providerFetch(token, download), limit)) };
}

// Resolve the target and revision from Google, never from model-supplied metadata.
// drive.file permits writes only to files already opened with or created by this app.
export async function prepareDocsAppend(token: string, id: string, scopes: string) {
  const file = await providerJson<{
    id: string;
    mimeType: string;
    trashed?: boolean;
    capabilities?: { canEdit?: boolean };
    isAppAuthorized?: boolean;
  }>(
    token,
    `${DRIVE_FILES}/${id}?supportsAllDrives=true&fields=id,mimeType,trashed,capabilities(canEdit),isAppAuthorized`,
  );
  const fullDrive = scopes.split(/\s+/u).includes("https://www.googleapis.com/auth/drive");
  if (
    file.id !== id ||
    file.mimeType !== GOOGLE_DOCS_MIME_TYPE ||
    file.trashed ||
    file.capabilities?.canEdit !== true ||
    (!fullDrive && file.isAppAuthorized !== true)
  )
    throw new Error("google_document_write_not_authorized");
  const doc = await providerJson<{
    documentId: string;
    title: string;
    revisionId?: string;
    tabs?: Array<{ tabId: string; childTabs?: unknown[] }>;
  }>(
    token,
    `${DOCUMENTS}/${id}?includeTabsContent=true&fields=documentId,title,revisionId,tabs(tabId,childTabs(tabId))`,
  );
  if (
    doc.documentId !== id ||
    typeof doc.title !== "string" ||
    !doc.title ||
    typeof doc.revisionId !== "string" ||
    !doc.revisionId ||
    !Array.isArray(doc.tabs) ||
    doc.tabs.length !== 1 ||
    doc.tabs[0].childTabs?.length
  )
    throw new Error("google_document_requires_single_editable_tab");
  return { title: doc.title, revisionId: doc.revisionId };
}

export async function appendDocsText(token: string, id: string, text: string, revisionId: string) {
  const result = await providerJson<{ documentId: string; replies?: unknown[] }>(
    token,
    `${DOCUMENTS}/${id}:batchUpdate`,
    {
      writeControl: { requiredRevisionId: revisionId },
      requests: [{ insertText: { endOfSegmentLocation: {}, text } }],
    },
  );
  if (result.documentId !== id || result.replies?.length !== 1)
    throw new Error("google_document_write_unconfirmed");
}

// documents.create creates only a blank Doc in the selected account's My Drive.
// Any subsequent edits must be separately staged against its current revision.
export async function createBlankDoc(token: string, title: string) {
  const result = await providerJson<{ documentId: string; title: string }>(
    token,
    `${DOCUMENTS}?fields=documentId,title`,
    { title },
  );
  if (
    !result.documentId ||
    googleDriveFileId(result.documentId) !== result.documentId ||
    result.title !== title
  )
    throw new Error("google_document_creation_unconfirmed");
  return result.documentId;
}
