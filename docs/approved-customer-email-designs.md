# Approved customer email presentation

The approved 28 December 2026 review covers twelve customer designs: seven hosted
authentication/security templates, two team invitation seat types, and three
deletion notices. The native chat heading and wordmark font, pill actions, and
16px link/detail cards match that review. Subjects, wording, links and
provider template variables are not changed.

The application renderers update only new team invitations and the three
deletion notices. Other application messages and the older authentication
queue renderers are intentionally untouched. Team invitations already saved
for dispatch keep their original stored payload. Account notification rows
that started sending are not requeued by this change.

The seven hosted templates are maintained outside the application in the auth
provider. A reviewed source change is not a provider configuration change.
To prepare a future separate, authorized rollout, privately export the current
seven templates as an array of objects with `slug`, `subject`, and `html`.
Use the existing provider source and preserve its actual footer content; do not
copy the preview's masked address or sample links into production.

```sh
node scripts/auth-email/prepare-approved-hosted-designs.mjs current-private.json proposed-private.json
```

The command is offline and refuses to overwrite files or accept unknown template
shapes. Compare the proposed output with the latest provider export, verify
all seven directions/copies/placeholders, and keep the original securely for
rollback. Do not commit private exports. No management API, send, deployment,
or provider write is performed by this command. A provider rollout and actual
email-client verification require separate authorization.
