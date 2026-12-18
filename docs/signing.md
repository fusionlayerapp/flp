# FLP Artifact Signing

Marketplace- and registry-distributed FLP artifacts use a single cryptographic signing scheme (Ed25519 or ML-DSA over a canonical SHA-384 digest) with optional root-issued delegated publisher certificates.

## Envelope format

Signatures live directly on the parsed FLP document at the top level:

```yaml
meta:
  uacp: "0.7.0"
  kind: policy
  id: "@acme/eu-guard"
  version: "1.0.0"
signedAt: "2026-12-04T12:00:00.000Z"
signature: "<base64-signature>"
publisherCert: # optional; required unless signed directly by the trusted root key
  version: 1
  publisherId: "@acme"
  subjectPublicKeyPem: "-----BEGIN PUBLIC KEY-----..."
  allowedIds: ["@acme/*"]
  allowedKinds: ["policy", "pack"]
  allowedCapabilities: ["*"]
  notBefore: "2026-01-01T00:00:00.000Z"
  notAfter: "2027-01-01T00:00:00.000Z"
  signature: "<base64-root-signature>"
```

There is no separate `.sig` file, no `sigVersion` field, and no SHA-256 fallback.

## Canonical SHA-384 digest

1. Strip `signature`, `signedAt`, and `publisherCert` from both the top level and `meta`.
2. Canonicalize recursively: sort object keys lexicographically (omitting `undefined` values); preserve array element order.
3. Serialize with compact JSON (`JSON.stringify`).
4. Compute the SHA-384 digest over UTF-8 bytes:

```
FLP-ARTIFACT-SIG\n<canonical-json>\nsignedAt:<ISO-8601-UTC>
```

5. Sign the raw 48-byte SHA-384 digest with the signer private key (Ed25519 or ML-DSA) and encode the signature as standard `base64` in top-level `signature`.

## Delegated publisher certificates

A root key may delegate signing authority to a publisher key via `publisherCert` (`version: 1`):

- Signed payload: UTF-8 `FLP-ARTIFACT-PUBCERT\n` followed by compact canonical JSON of `{ version, publisherId, subjectPublicKeyPem, allowedIds, allowedKinds, allowedCapabilities, notBefore, notAfter }`.
- `signedAt` must be ISO-8601 UTC, not more than 5 minutes ahead of the verifier's clock, and inside `[notBefore, notAfter]`.
- `notAfter` is also checked against the verifier's clock at verification (install) time. `signedAt` is chosen by the signer, so checking it alone would let a leaked, expired publisher key backdate new signatures into its validity window.
- Verifiers enforce `allowedIds`, `allowedKinds`, and `allowedCapabilities` from the certificate, and fail closed if top-level and `meta` `id`/`kind` disagree or if `publisherCert` is absent when the signer is not the trusted root key.
