/** Approved upstream prices are in currency cents. No provider price defaults. */
export function quoteEnterpriseProviderUsage(records, provider, model, usage, at = Date.now()) {
  if (!Array.isArray(records) || !usage || typeof usage !== "object" || Array.isArray(usage))
    throw new Error("enterprise_provider_pricing_invalid");
  let cents = 0;
  for (const [dimension, units] of Object.entries(usage)) {
    if (!Number.isSafeInteger(units) || units < 0 || units > 1_000_000_000)
      throw new Error("enterprise_provider_usage_invalid");
    const matches = records.filter(
      (row) =>
        row.provider === provider &&
        row.upstream_model === model &&
        row.billing_dimension === dimension &&
        row.currency === "USD" &&
        row.active === true &&
        row.verification_status === "approved" &&
        Date.parse(row.effective_at) <= at &&
        Date.parse(row.expires_at) > at,
    );
    if (matches.length !== 1) throw new Error("enterprise_provider_price_missing");
    const price = Number(matches[0].unit_price),
      quantity = Number(matches[0].unit_quantity);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity <= 0)
      throw new Error("enterprise_provider_pricing_invalid");
    cents += (units * price) / quantity;
  }
  const costMicros = Math.ceil(cents * 10_000);
  if (!Number.isSafeInteger(costMicros) || costMicros < 0 || costMicros > 100_000_000)
    throw new Error("enterprise_provider_cost_exceeded");
  return costMicros;
}

/** The voice transport requests MPEG-1 Layer III, 44.1 kHz, 128 kbps only. */
export function enterpriseMp3Seconds(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > 16 * 1024 * 1024)
    throw new Error("enterprise_audio_receipt_invalid");
  let offset = 0,
    frames = 0;
  if (bytes[0] === 73 && bytes[1] === 68 && bytes[2] === 51) {
    if (bytes.length < 10 || bytes.slice(6, 10).some((part) => part > 127))
      throw new Error("enterprise_audio_receipt_invalid");
    offset = 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]);
    if (bytes[5] & 16) offset += 10;
  }
  while (offset < bytes.length) {
    if (
      bytes.length - offset === 128 &&
      bytes[offset] === 84 &&
      bytes[offset + 1] === 65 &&
      bytes[offset + 2] === 71
    ) {
      offset += 128;
      break;
    }
    if (
      offset + 4 > bytes.length ||
      bytes[offset] !== 255 ||
      (bytes[offset + 1] & 254) !== 250 ||
      (bytes[offset + 2] & 252) !== 144
    )
      throw new Error("enterprise_audio_receipt_invalid");
    const length = 417 + ((bytes[offset + 2] >> 1) & 1);
    if (offset + length > bytes.length) throw new Error("enterprise_audio_receipt_invalid");
    frames++;
    offset += length;
  }
  if (!frames || offset !== bytes.length) throw new Error("enterprise_audio_receipt_invalid");
  return Math.ceil((frames * 1152) / 44100);
}
