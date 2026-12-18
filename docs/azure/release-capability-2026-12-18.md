# PR 841 release capability — December 18, 2026

This is a read-only capability record. It is not deployment acceptance. The owner authorized a green, verified PR followed by production release; no additional conversational approval is needed for that agreed sequence. Existing GitHub environment protection and Azure permissions still apply.

## What is established

| Capability                              | Evidence and limit                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private production image build          | `build-ghcr-production-candidate.yml` is enabled. [Run 50164569809](https://github.com/Blockigaming/KovaGPT/actions/runs/50164569809) succeeded for main commit `93644754ee3a60d9ccda45435458a3a160ec68cc` on December 17. It builds and pushes an immutable private GHCR image; it does not contact Azure to deploy.                                                                           |
| Private staging image build             | `build-ghcr-staging-candidate.yml` builds the exact same-repository PR head when `build-staging-image` is applied. It requires an isolated staging Supabase project and records the digest. It contains no Azure login or deployment step.                                                                                                                                                      |
| Existing staging application            | `/api/version` and `/api/health` identified commit `052a9bac63c4e77dc2e3744c5a666184f060fc59`, built `2026-12-18T19:12:36.252Z`, environment `staging`, at `ca-kovagpt-staging.happyocean-f22e668f.eastus.azurecontainerapps.io`. That is not the PR 841 candidate.                                                                                                                             |
| Production target in repository records | `kovagpt-prod-web` in `rg-kovagpt-prod`, canonical host `kovagpt.com`, private `ghcr.io/blockigaming/kovagpt-web` images. The current revision, digest, traffic and configuration require a fresh live read.                                                                                                                                                                                    |
| Existing production federation          | Workflows use protected `KOVAGPTPROD_AZURE_CLIENT_ID`, `KOVAGPTPROD_AZURE_TENANT_ID` and `KOVAGPTPROD_AZURE_SUBSCRIPTION_ID`. [Preflight run 42510131112](https://github.com/Blockigaming/KovaGPT/actions/runs/42510131112) successfully authenticated on November 8, then failed its read-only preflight. Its receipt is no longer available, and the logs do not establish the failure cause. |
| Current deployment permission           | Unverified. `release-pr716-once.yml` documents the existing production identity as Reader and directs promotion through the owner's signed-in Azure session. Historical login and successful GHCR builds do not prove present app write permission. No staging Azure federation is established by the current staging build workflow.                                                           |

The scratch executor has no `az` executable. The available GitHub connector can read workflow runs, jobs, logs and artifacts, but does not expose an Azure management API or environment administration. A production endpoint returning 403 from this executor was not isolated from network/proxy policy and is not recorded as an application failure.

## Safe next steps after candidate checks pass

1. Match the tested PR head, successful checks, image build source, OCI source/tree labels and immutable digest. After merge, build the exact approved main commit through the existing production GHCR workflow. Staging and production require separate images because their browser configuration is compiled in.
2. Use an already authorized Azure management session to read the exact app, account, revision, digest, ingress, traffic, registry references and scaling. Save a private rollback snapshot without printing environment or secret values. Check staging ownership before replacement: another task is using the shared staging app for voice verification.
3. Verify effective permission on that exact app, including app read/write and revision read/activate/deactivate operations. Recheck live state immediately before any write. An existing Reader identity must fail closed; do not grant broad roles, substitute an identity, or weaken environment protection to force a release.
4. In Multiple revision mode, keep the verified healthy rollback revision at 100% traffic. Update only the existing container's immutable image and a fresh revision suffix. Compare configuration, identities, env/secret references and scale settings with the snapshot. Wait for the exact candidate revision to become healthy. Do not apply the frozen production Bicep template or use `az containerapp up`.
5. Promote traffic deliberately, verify the canonical host's `/api/version`, `X-Kova-Build` and `/api/health`, then perform the requested real authenticated acceptance. Return traffic to the saved healthy revision on failure. Direct-origin protection can reject revision-specific hostnames, so those hostnames cannot substitute for canonical-host acceptance.
6. After success, retain the deployed revision and a usable rollback. Deactivate only obsolete revisions with no traffic and verify their replicas stopped. Do not stop the shared staging app while another verification task still owns its window.

No general image-promotion workflow was added during this audit. An additive, reviewed workflow could implement these operations with exact-source/digest and compare-before-write guards, per-app concurrency, protected environments and OIDC. It would still require current Azure permissions and a valid staging federation binding; adding YAML does not supply either capability.

## Existing paths that must not be repurposed

- `release-pr716-once.yml` and its script are pinned to the historical PR 716 source and PR 715 rollback revision. Their guards remain intact.
- The migration-frozen production Bicep and plan workflow describe disabled ingress/Single revision mode and are not a live image-update path.
- Existing ACR-only provenance/preflight scripts do not accept the current private GHCR image format. A green result must not be asserted by relabeling a digest or bypassing those checks.
- `production-api-operator.yml` manages bounded secret/reference operations, not application image deployment. The old `ca-kovagpt-dev` workflow targets a different resource.

## Platform references checked

- [Azure CLI: container app update](https://learn.microsoft.com/en-us/cli/azure/containerapp?view=azure-cli-latest#az-containerapp-update) documents image updates and new revisions in Multiple mode.
- [Azure management permissions](https://learn.microsoft.com/en-us/azure/role-based-access-control/permissions/compute#microsoftapp) lists app write and separate revision activate/deactivate actions.
- [Revision management](https://learn.microsoft.com/en-us/azure/container-apps/revisions-manage) documents that deactivation stops a revision's running replicas.
- [GitHub-to-Azure OIDC](https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect) requires a configured federation and an appropriate Azure role; protected-environment approval still controls access to environment secrets.
