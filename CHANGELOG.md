# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security
- Publisher certificate expiry is now also checked against the verifier's clock, not only the signer-supplied `signedAt`, so an expired publisher key can no longer backdate new signatures (#26). `verifyArtifact` takes an optional `now` (ms) for testing.

### Changed
- Examples, docs and the meta schema description now reference UACP 0.7.0 (#24).
- Examples and docs now reference the published UACP version 0.6.0 (#16).
- `pack` now uses the common `meta` block like every other signed kind (root: `meta`, `license`, `primitives`, `actions`, `tags`); `meta.name` is required for packs. The flat pack form is no longer accepted. Packs can now be signed with FLP-SIG-V2 (#17).
- `meta` gains optional `name` and `description` display fields for every kind (#17).
- `meta.kind` no longer lists `template`; templates keep their flat root (#17).

## [1.0.0] - 2026-05-31

### Added
- JSON Schema definitions for all 9 primitive kinds: `policy`, `guideline`, `intent`, `strategy`, `behavior`, `playbook`, `routine`, `template`, `pack`
- `flp-lint` CLI v1.0.0 — validates primitive YAML files against their kind schemas, reports structured errors
- 16 reference primitives in `examples/` covering each primitive kind, MIT-licensed
- Signature format specification in `docs/signing.md` — Ed25519 detached signatures over SHA-256 of primitive YAML bytes
- `pack` kind schema supporting versioned bundles of multiple primitives with dependency declarations
- `INDEX.json` schema for federated community catalog discovery

[Unreleased]: https://github.com/fusionlayerapp/flp/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/fusionlayerapp/flp/releases/tag/v1.0.0
