import type { AuthedCaller } from "@/lib/api-auth.server";
import { beginChatMemoryWrite } from "@/lib/chat-summary.server";
import { loose } from "@/lib/supabase-loose";
import {
  ACCOUNT_MEMORY_CHAT_ID,
  ACCOUNT_MEMORY_TITLE,
  initialAccountMemory,
  validAccountMemoryText,
} from "@/lib/account-memory-summary.mjs";

export type AccountMemorySummary = {
  text: string;
  version: string | null;
  sourceId: string | null;
};

const PENDING_TITLE = "Kova account memory initialization";
type MemoryRow = { id: string; summary: string; updated_at: string; title: string | null };
const versionOf = (row: MemoryRow) => `${row.id}:${row.updated_at}`;
const snapshotOf = (row: MemoryRow): AccountMemorySummary => ({
  text: row.summary,
  version: versionOf(row),
  sourceId: row.id,
});

export class AccountMemoryConflict extends Error {
  constructor() {
    super("Memory changed in another request. Refresh before saving again.");
    this.name = "AccountMemoryConflict";
  }
}

function memoryTable(auth: AuthedCaller) {
  // Use the caller's existing row-level-security identity. Every read and write
  // also pins the owner explicitly. No new public database policy is required.
  return loose(auth.supabaseUser).from("chat_memories");
}

async function readCanonical(auth: AuthedCaller, signal: AbortSignal) {
  const result = await memoryTable(auth)
    .select("id,summary,updated_at,title")
    .eq("user_id", auth.userId)
    .eq("chat_id", ACCOUNT_MEMORY_CHAT_ID)
    .abortSignal(signal)
    .maybeSingle();
  if (result.error) throw new Error("account_memory_read_unavailable");
  const row = result.data as MemoryRow | null;
  if (row && !validAccountMemoryText(row.summary)) throw new Error("account_memory_invalid");
  return row;
}

export async function readAccountMemorySummary(
  auth: AuthedCaller,
  signal = AbortSignal.timeout(8_000),
): Promise<AccountMemorySummary> {
  const row = await readCanonical(auth, signal);
  if (row && row.title !== PENDING_TITLE) return snapshotOf(row);
  // A user who has not edited a canonical summary yet can recover durable
  // facts from previously saved owner notes. Project records stay project-only.
  // Once the canonical row exists (including when emptied), never rebuild it
  // from older notes that the person may have deliberately removed.
  const legacy = await memoryTable(auth)
    .select("chat_id,summary,automatic")
    .eq("user_id", auth.userId)
    .neq("chat_id", ACCOUNT_MEMORY_CHAT_ID)
    .order("updated_at", { ascending: false })
    .limit(100)
    .abortSignal(signal);
  if (legacy.error) throw new Error("account_memory_read_unavailable");
  return {
    text: initialAccountMemory(legacy.data),
    version: row ? versionOf(row) : null,
    sourceId: null,
  };
}

export async function replaceAccountMemorySummary(
  auth: AuthedCaller,
  epoch: number,
  expectedVersion: string | null,
  text: string,
  requestSignal: AbortSignal,
): Promise<AccountMemorySummary> {
  if (!validAccountMemoryText(text)) throw new Error("account_memory_invalid");
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(10_000)]);
  let row = await readCanonical(auth, signal);
  if ((row ? versionOf(row) : null) !== expectedVersion) throw new AccountMemoryConflict();

  if (!row) {
    // Seed only a content-free row using the existing unique (user_id, chat_id)
    // constraint. Never upsert here: two first writes must not overwrite one
    // another. The durable privacy epoch is checked again after insertion,
    // before any personal text can be stored.
    const seeded = await memoryTable(auth)
      .insert({
        user_id: auth.userId,
        chat_id: ACCOUNT_MEMORY_CHAT_ID,
        title: PENDING_TITLE,
        summary: "",
        message_count: 0,
        automatic: false,
      })
      .select("id,summary,updated_at,title")
      .abortSignal(signal)
      .single();
    if (seeded.error?.code === "23505") throw new AccountMemoryConflict();
    if (seeded.error || !seeded.data) throw new Error("account_memory_seed_unavailable");
    row = seeded.data as MemoryRow;
  }

  signal.throwIfAborted();
  if ((await beginChatMemoryWrite(auth.supabaseAdmin, auth.userId)) !== epoch)
    throw new AccountMemoryConflict();
  if (auth.revalidateSession && !(await auth.revalidateSession()))
    throw new AccountMemoryConflict();
  signal.throwIfAborted();

  if (row.summary === text && row.title === ACCOUNT_MEMORY_TITLE) return snapshotOf(row);

  // Deletion removes the exact row. A delayed update cannot recreate it or
  // target a new row seeded by a newer request, even across devices.
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString();
  const result = await memoryTable(auth)
    .update({ title: ACCOUNT_MEMORY_TITLE, summary: text, updated_at: updatedAt })
    .eq("user_id", auth.userId)
    .eq("chat_id", ACCOUNT_MEMORY_CHAT_ID)
    .eq("id", row.id)
    .eq("updated_at", row.updated_at)
    .select("id,summary,updated_at,title")
    .abortSignal(signal)
    .maybeSingle();
  if (result.error) throw new Error("account_memory_write_unavailable");
  if (!result.data) throw new AccountMemoryConflict();
  return snapshotOf(result.data as MemoryRow);
}
