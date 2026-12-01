"""Server-side quickstart and disposable resource recipes; import performs no I/O."""


def quickstart(client, *, model, input_text, budget, approve):
    accepted = dict(budget)
    discovery = client.models(model)
    if not any(row["id"] == model and row["capability"] == "chat" for row in discovery["data"]):
        raise ValueError("model_not_eligible")
    request = {"model": model, "input": input_text, "max_output_tokens": 100}
    quote = client.quote("responses", request)
    if quote["currency"] != accepted["currency"] or quote["maximumCharge"] > accepted["maximum_charge"]:
        raise ValueError("quote_outside_budget")
    if approve({key: quote[key] for key in ("currency", "maximumCharge", "expiresAt")}) is not True:
        return {"status": "declined"}
    with client.execute("responses", request, quote=quote, **accepted) as response:
        return {"status": "received", "result": response.json()}


def private_document(client, *, upload_key, text, query):
    file = client.file_upload({"filename": "example.txt", "mimeType": "text/plain", "text": text}, idempotency_key=upload_key)
    try:
        retrieved = client.file_retrieve(file["id"])
        hits = client.file_search({"query": query, "file_ids": [file["id"]], "limit": 3})
        return {"file": retrieved, "hits": hits}
    finally:
        client.file_delete(file["id"])


def compact_conversation(client, *, id, first_id, second_id, summary_id, first, second, summary):
    conversation = client.conversation_create({"id": id, "title": "Disposable integration example"})
    if conversation["revision"] != 0:
        raise ValueError("conversation_not_fresh")
    try:
        a = client.conversation_append({"id": id, "expected_revision": 0, "item": {"id": first_id, "role": "user", "content": first}})
        b = client.conversation_append({"id": id, "expected_revision": a["revision"], "item": {"id": second_id, "role": "assistant", "content": second}})
        compacted = client.conversation_compact({"id": id, "expected_revision": b["revision"], "item_ids": [first_id, second_id], "summary": {"id": summary_id, "content": summary}})
        return client.conversation_items(id, compacted["revision"], page=0)
    finally:
        client.conversation_delete(id)
