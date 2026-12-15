import { createHash, randomBytes } from "node:crypto";
import {
  APP_ID,
  BASELINE,
  PRODUCTION,
  OperatorFailure,
  validateRevision,
} from "../../scripts/azure/reviewed-release-guards.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const sha = digest("reviewed operator source fixture").slice(0, 40);
export const RELEASE = Object.freeze({
  sha,
  revision: `${PRODUCTION.app}--release-${sha.slice(0, 12)}`,
  image: `ghcr.io/blockigaming/kovagpt-web@sha256:${digest("reviewed operator immutable image fixture")}`,
});
// Generate credential-shaped test inputs only inside this test process. No
// stable key or private payload is stored in source or written to a receipt.
export const PUBLIC_KEY = `sb_publishable_${randomBytes(32).toString("base64url")}`;
export const PRIVATE_CANARY = `sb_secret_${randomBytes(32).toString("base64url")}`;
export const clone = (value) => structuredClone(value);
export const jsonResponse = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export function operatorFixture({ live = false } = {}) {
  const initial = live ? RELEASE : BASELINE;
  const template = (release) => ({
    revisionSuffix: `release-${release.sha.slice(0, 12)}`,
    containers: [
      {
        name: "web",
        image: release.image,
        resources: { cpu: 0.25, memory: "0.5Gi" },
        env: [
          { name: "AZURE_ENVIRONMENT", value: "production" },
          { name: "KOVA_PRODUCTION_ORIGIN_MODE", value: "azure-direct" },
          { name: "KOVA_AZURE_PUBLIC_ORIGIN", value: `https://${PRODUCTION.fqdn}` },
          { name: "KOVA_AZURE_CUSTOM_PUBLIC_ORIGIN", value: PRODUCTION.origin },
          { name: "SUPABASE_URL", value: PRODUCTION.backend },
          { name: "SUPABASE_PUBLISHABLE_KEY", value: PUBLIC_KEY },
          { name: "SUPABASE_SERVICE_ROLE_KEY", secretRef: PRODUCTION.serviceSecret },
          { name: "KOVA_ADMIN_USER_IDS", value: "" },
        ],
      },
    ],
    scale: { minReplicas: 1, maxReplicas: 4 },
  });
  const revision = (release) => ({
    id: `${APP_ID}/revisions/${release.revision}`,
    name: release.revision,
    properties: {
      active: true,
      healthState: "Healthy",
      runningState: "Running",
      provisioningState: "Provisioned",
      template: template(release),
    },
  });
  const state = {
    account: {
      id: PRODUCTION.subscription,
      tenantId: PRODUCTION.tenant,
      state: "Enabled",
      environmentName: "AzureCloud",
    },
    cloud: { name: "AzureCloud", endpoints: { resourceManager: "https://management.azure.com/" } },
    app: {
      id: APP_ID,
      name: PRODUCTION.app,
      type: "Microsoft.App/containerApps",
      location: "eastus",
      identity: { type: "SystemAssigned", principalId: "fixture-managed-identity" },
      properties: {
        runningStatus: "Running",
        provisioningState: "Succeeded",
        latestRevisionName: initial.revision,
        latestReadyRevisionName: initial.revision,
        configuration: {
          activeRevisionsMode: "Multiple",
          secrets: [{ name: PRODUCTION.serviceSecret }],
          ingress: {
            external: true,
            allowInsecure: false,
            targetPort: 3000,
            fqdn: PRODUCTION.fqdn,
            customDomains: [
              {
                name: "kovagpt.com",
                bindingType: "SniEnabled",
                certificateId: `/subscriptions/${PRODUCTION.subscription}/resourceGroups/${PRODUCTION.group}/providers/Microsoft.App/managedEnvironments/fixture/certificates/fixture`,
              },
            ],
            traffic: [{ revisionName: initial.revision, weight: 100 }],
          },
        },
        template: template(initial),
      },
    },
    revisions: new Map([[BASELINE.revision, revision(BASELINE)]]),
    calls: [],
    mutations: [],
    probes: [],
    requests: [],
    posts: [],
    beforeAzure: null,
    beforeMutation: null,
    afterMutation: null,
    backend: null,
    publicFailureNew: false,
    probeFailAt: null,
    secretReads: 0,
  };
  if (live) state.revisions.set(RELEASE.revision, revision(RELEASE));
  const argument = (args, name) => args[args.indexOf(name) + 1];
  const setTraffic = (name) => {
    state.app.properties.configuration.ingress.traffic = [{ revisionName: name, weight: 100 }];
  };
  const served = () =>
    state.app.properties.configuration.ingress.traffic.find((entry) => entry.weight === 100)
      ?.revisionName;
  const az = async (args, options = {}) => {
    state.calls.push({ args: clone(args), options: clone(options) });
    await state.beforeAzure?.(args, options);
    const prefix = args.slice(0, 3).join(" ");
    if (prefix === "account show") return clone(state.account);
    if (prefix === "cloud show") return clone(state.cloud);
    if (args[0] === "containerapp" && args[1] === "show") return clone(state.app);
    if (prefix === "containerapp revision show")
      return clone(state.revisions.get(argument(args, "--revision")));
    if (prefix === "containerapp revision list") return [...state.revisions.keys()];
    if (prefix === "containerapp secret list") {
      state.secretReads++;
      return [{ name: PRODUCTION.serviceSecret, value: PRIVATE_CANARY }];
    }
    if (prefix === "containerapp replica list")
      return [
        {
          name: `${argument(args, "--revision")}-fixture-123`,
          containers: ["web"],
        },
      ];
    if (args[0] === "containerapp" && args[1] === "exec") {
      const selected = argument(args, "--revision") === BASELINE.revision ? BASELINE : RELEASE;
      return `KOVA_REVIEWED_REVISION_PROBE=${JSON.stringify({ schemaVersion: 1, status: "passed", sourceSha: selected.sha, platformIdentity: "matched", health: "ok", readiness: "ready" })}\n`;
    }
    const kind =
      prefix === "containerapp revision copy"
        ? "create"
        : args.slice(0, 4).join(" ") === "containerapp ingress traffic set"
          ? "traffic"
          : null;
    if (!kind) throw new Error(`Unexpected mock Azure command: ${prefix}`);
    await state.beforeMutation?.(kind, args, options);
    state.mutations.push({ kind, args: clone(args), options: clone(options) });
    if (kind === "create") {
      state.revisions.set(RELEASE.revision, revision(RELEASE));
      state.app.properties.template = template(RELEASE);
      state.app.properties.latestRevisionName = RELEASE.revision;
      state.app.properties.latestReadyRevisionName = RELEASE.revision;
    } else setTraffic(argument(args, "--revision-weight").replace(/=100$/u, ""));
    await state.afterMutation?.(kind, args, options);
    return clone(state.app);
  };
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    state.requests.push({ url: url.href, method: init.method ?? "GET" });
    if (url.origin === PRODUCTION.origin) {
      const liveRelease = served() === BASELINE.revision ? BASELINE : RELEASE;
      if (state.publicFailureNew && liveRelease === RELEASE)
        return jsonResponse({ status: "unavailable" }, 503);
      if (url.pathname === "/api/version") return jsonResponse({ sha: liveRelease.sha });
      if (url.pathname === "/api/health")
        return jsonResponse({ status: "ok", build: liveRelease.sha });
      if (url.pathname === "/api/readyz") return jsonResponse({ status: "ready" });
      throw new Error("Unexpected mock public endpoint");
    }
    if (url.origin !== PRODUCTION.backend) throw new Error("Unexpected mock network target");
    if (init.method === "POST") state.posts.push({ path: url.pathname, method: init.method });
    return (await state.backend?.(url, init)) ?? jsonResponse([]);
  };
  const probe = async (_az, release) => {
    state.probes.push(release.revision);
    if (state.probes.length === state.probeFailAt)
      throw new OperatorFailure("runtime_probe_identity_or_readiness_failed");
    validateRevision(state.revisions.get(release.revision), release);
    return {
      sourceSha: release.sha,
      health: "ok",
      readiness: "ready",
      platformIdentity: "matched",
      revision: release.revision,
      replica: `${release.revision}-fixture-123`,
    };
  };
  return { state, az, fetchImpl, probe, setTraffic };
}
