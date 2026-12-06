import { inflateRawSync } from "node:zlib";
import { XMLParser, XMLValidator } from "fast-xml-parser";

const protocol = "urn:oasis:names:tc:SAML:2.0:protocol";
const postBinding = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST";
const decoder = new TextDecoder("utf-8", { fatal: true });
const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  processEntities: { maxTotalExpansions: 256, maxExpandedLength: 65536 },
  ignoreDeclaration: true,
  ignorePiTags: true,
  maxNestedTags: 32,
});

function samlRoot(data: string, name: string, compressed: boolean) {
  if (!data || data.length > 65536 || !/^[a-z0-9+/]+={0,2}$/i.test(data)) return;
  try {
    const bytes = Buffer.from(data, "base64");
    if (bytes.toString("base64") !== data) return;
    const xml = decoder.decode(
      compressed ? inflateRawSync(bytes, { maxOutputLength: 16384 }) : bytes,
    );
    if (/<!\s*(?:DOCTYPE|ENTITY)/iu.test(xml) || XMLValidator.validate(xml) !== true) return;
    const roots = Object.entries(parser.parse(xml));
    if (roots.length !== 1) return;
    const [tag, value] = roots[0];
    const parts = tag.split(":");
    if (parts.length > 2 || parts.at(-1) !== name || !value || typeof value !== "object") return;
    const attributes = value as Record<string, unknown>;
    const namespace = parts.length === 2 ? `@_xmlns:${parts[0]}` : "@_xmlns";
    if (attributes[namespace] === protocol && attributes["@_Version"] === "2.0") return attributes;
  } catch {
    // Malformed or over-limit authentication messages never authorize a return.
  }
}

export function samlPostTarget(originalOrigin: string, target: URL) {
  const fields = target.searchParams;
  if (
    fields.getAll("SAMLRequest").length !== 1 ||
    fields.getAll("RelayState").length > 1 ||
    fields.has("response_type") ||
    fields.has("SAMLResponse")
  )
    return;
  const relayState = fields.get("RelayState");
  if (relayState !== null && !/^[\x21-\x7e]{1,80}$/.test(relayState)) return;
  const request = samlRoot(fields.get("SAMLRequest")!, "AuthnRequest", true);
  const id = request?.["@_ID"];
  const consumer = request?.["@_AssertionConsumerServiceURL"];
  const destination = request?.["@_Destination"];
  const binding = request?.["@_ProtocolBinding"];
  if (
    typeof id !== "string" ||
    !/^[a-z_][a-z0-9_.-]{0,255}$/i.test(id) ||
    typeof consumer !== "string" ||
    (binding !== undefined && binding !== postBinding)
  )
    return;
  const callback = URL.parse(consumer);
  const endpoint = new URL(target);
  for (const field of ["SAMLRequest", "RelayState", "SigAlg", "Signature"])
    endpoint.searchParams.delete(field);
  if (
    !callback ||
    callback.origin !== originalOrigin ||
    callback.username ||
    callback.password ||
    callback.hash ||
    callback.href.length > 4096 ||
    (destination !== undefined && destination !== endpoint.href)
  )
    return;
  return { callback: callback.href, id, relayState };
}

export function matchesSamlPost(
  grant: NonNullable<ReturnType<typeof samlPostTarget>>,
  fields: URLSearchParams,
) {
  if (
    fields.getAll("SAMLResponse").length !== 1 ||
    fields.getAll("RelayState").length !== (grant.relayState === null ? 0 : 1) ||
    fields.get("RelayState") !== grant.relayState ||
    [...fields.keys()].some((key) => key !== "SAMLResponse" && key !== "RelayState")
  )
    return false;
  const response = samlRoot(fields.get("SAMLResponse")!, "Response", false);
  // Validate only the relay boundary. The relying party still verifies the
  // signature, assertion audience, timestamps, and application session.
  return response?.["@_InResponseTo"] === grant.id && response["@_Destination"] === grant.callback;
}
