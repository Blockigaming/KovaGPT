// Runnable server-side integration recipes. Importing this module performs no I/O.
// Callers supply their own client, stable IDs, limits, and explicit approval callback.
export async function quickstart(client, { model, input, budget, approve }) {
  const accepted = { ...budget };
  const discovery = await client.models({ id: model });
  if (!discovery.data.some((row) => row.id === model && row.capability === "chat"))
    throw new Error("model_not_eligible");
  const request = { model, input, max_output_tokens: 100 };
  const quote = await client.quote("responses", request);
  if (quote.currency !== accepted.currency || quote.maximumCharge > accepted.maximumCharge)
    throw new Error("quote_outside_budget");
  // Do not pass the signed credential or mutable request to a UI approval callback.
  if (
    (await approve({
      currency: quote.currency,
      maximumCharge: quote.maximumCharge,
      expiresAt: quote.expiresAt,
    })) !== true
  )
    return { status: "declined" };
  const response = await client.execute("responses", request, { ...accepted, quote });
  // Consume the response even when the caller does not use the generated output.
  return { status: "received", result: await response.json() };
}

export async function privateDocument(client, { uploadKey, text, query }) {
  const file = await client.files.upload(
    { filename: "example.txt", mimeType: "text/plain", text },
    { idempotencyKey: uploadKey },
  );
  // Keep file.id in the caller's own operation record before proceeding in a real application.
  try {
    const retrieved = await client.files.retrieve(file.id);
    const hits = await client.files.search({ query, file_ids: [file.id], limit: 3 });
    return { file: retrieved, hits };
  } finally {
    // This recipe owns a disposable file only; don't use it on shared persistent data.
    await client.files.delete(file.id);
  }
}

export async function compactConversation(
  client,
  { id, firstId, secondId, summaryId, first, second, summary },
) {
  const conversation = await client.conversations.create({
    id,
    title: "Disposable integration example",
  });
  // This recipe assumes a fresh disposable conversation. Do not compact a shared history.
  if (conversation.revision !== 0) throw new Error("conversation_not_fresh");
  try {
    const a = await client.conversations.append({
      id,
      expected_revision: 0,
      item: { id: firstId, role: "user", content: first },
    });
    const b = await client.conversations.append({
      id,
      expected_revision: a.revision,
      item: { id: secondId, role: "assistant", content: second },
    });
    const compacted = await client.conversations.compact({
      id,
      expected_revision: b.revision,
      item_ids: [firstId, secondId],
      summary: { id: summaryId, content: summary },
    });
    return await client.conversations.items(id, { page: 0, revision: compacted.revision });
  } finally {
    await client.conversations.delete(id);
  }
}
