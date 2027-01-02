import assert from "node:assert/strict";
import test from "node:test";
import {
  quoteEnterpriseProviderUsage,
  enterpriseMp3Seconds,
} from "../../src/lib/enterprise-provider-pricing.mjs";
const at = Date.parse("2026-12-02T00:00:00Z");
const row = (dimension, price, quantity = 1) => ({
  provider: "openai",
  upstream_model: "model",
  billing_dimension: dimension,
  unit_price: price,
  unit_quantity: quantity,
  currency: "USD",
  active: true,
  verification_status: "approved",
  effective_at: "2026-12-01T00:00:00Z",
  expires_at: "2026-12-03T00:00:00Z",
});
test("Enterprise pricing charges every approved dimension in currency micros", () => {
  assert.equal(
    quoteEnterpriseProviderUsage(
      [row("input_tokens", 100, 1_000_000), row("web_search_calls", 1)],
      "openai",
      "model",
      { input_tokens: 10_000, web_search_calls: 2 },
      at,
    ),
    30_000,
  );
  assert.equal(
    quoteEnterpriseProviderUsage(
      [row("input_tokens", 1, 1_000_000)],
      "openai",
      "model",
      { input_tokens: 1 },
      at,
    ),
    1,
  );
});
test("missing, ambiguous, revoked, stale, foreign, malformed or unbounded prices fail closed", () => {
  const good = row("voiceSeconds", 1);
  for (const prices of [
    [],
    [good, good],
    [{ ...good, provider: "other" }],
    [{ ...good, active: false }],
    [{ ...good, verification_status: "pending" }],
    [{ ...good, expires_at: "2026-12-01" }],
    [{ ...good, unit_quantity: 0 }],
    [{ ...good, unit_price: -1 }],
    [{ ...good, unit_price: Infinity }],
  ])
    assert.throws(() =>
      quoteEnterpriseProviderUsage(prices, "openai", "model", { voiceSeconds: 1 }, at),
    );
  for (const units of [NaN, Infinity, -1, 0.5, "1", 1_000_000_001])
    assert.throws(() =>
      quoteEnterpriseProviderUsage([good], "openai", "model", { voiceSeconds: units }, at),
    );
  assert.throws(() =>
    quoteEnterpriseProviderUsage(
      [row("voiceSeconds", 10001)],
      "openai",
      "model",
      { voiceSeconds: 1 },
      at,
    ),
  );
});
function frame(padding = false) {
  const bytes = new Uint8Array(padding ? 418 : 417);
  bytes.set([255, 251, padding ? 146 : 144, 0]);
  return bytes;
}
test("voice duration is read from complete provider-format MP3 frames, including metadata", () => {
  const frames = Array.from({ length: 40 }, (_, index) => frame(index % 2 === 1));
  const bytes = new Uint8Array(10 + frames.reduce((sum, value) => sum + value.length, 0) + 128);
  bytes.set([73, 68, 51, 4, 0, 0, 0, 0, 0, 0]);
  let offset = 10;
  for (const item of frames) {
    bytes.set(item, offset);
    offset += item.length;
  }
  bytes.set([84, 65, 71], offset);
  assert.equal(enterpriseMp3Seconds(bytes), 2);
  assert.equal(enterpriseMp3Seconds(frame()), 1);
});
test("audio receipts reject unsupported codecs, truncated frames and forged ID3 lengths", () => {
  for (const value of [
    new Uint8Array(),
    frame().slice(1),
    frame().slice(0, -1),
    new Uint8Array(417),
    new Uint8Array([73, 68, 51, 4, 0, 0, 127, 127, 127, 127]),
    new Uint8Array([...frame(), 0]),
  ])
    assert.throws(() => enterpriseMp3Seconds(value));
  const wrong = frame();
  wrong[2] = 128;
  assert.throws(() => enterpriseMp3Seconds(wrong));
});
