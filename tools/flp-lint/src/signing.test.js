import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeCanonicalArtifactDigest,
  generateFlpEd25519KeyPair,
  issueArtifactPublisherCert,
  signArtifact,
  verifyArtifact,
  evaluateFlpCapabilities,
} from './index.js'

describe('FLP Single Artifact Signing Scheme (SHA-384, signedAt, publisherCert)', () => {
  test('issues scoped publisher cert, signs artifact with SHA-384, and detects tampering', () => {
    const rootKeys = generateFlpEd25519KeyPair()
    const pubKeys = generateFlpEd25519KeyPair()

    const cert = issueArtifactPublisherCert({
      publisherId: '@acme',
      subjectPublicKeyPem: pubKeys.publicKeyPem,
      allowedIds: ['@acme/*'],
      allowedKinds: ['policy', 'pack'],
      rootPrivateKeyPem: rootKeys.privateKeyPem,
    })

    const doc = {
      meta: { uacp: '0.6.0', kind: 'policy', id: '@acme/eu-guard', version: '1.0.0' },
      rules: [{ type: 'pii_block' }],
    }
    const signed = signArtifact(doc, {
      privateKeyPem: pubKeys.privateKeyPem,
      publisherCert: cert,
    })
    assert.equal(typeof signed.signature, 'string')
    assert.equal(typeof signed.signedAt, 'string')
    assert.equal(signed.meta.sigVersion, undefined)
    assert.equal(computeCanonicalArtifactDigest(signed, { signedAt: signed.signedAt }).length, 48)

    const verified = verifyArtifact(signed, { rootPublicKeyPem: rootKeys.publicKeyPem })
    assert.equal(verified.valid, true)
    assert.equal(verified.trustedBy, 'publisherCert')
    assert.equal(verified.publisherId, '@acme')

    const tampered = { ...signed, rules: [{ type: 'budget_cap' }] }
    const bad = verifyArtifact(tampered, { rootPublicKeyPem: rootKeys.publicKeyPem })
    assert.equal(bad.valid, false)
  })

  test('signs and verifies a pack (meta block) and enforces kind/id scoping', () => {
    const rootKeys = generateFlpEd25519KeyPair()
    const pubKeys = generateFlpEd25519KeyPair()
    const cert = issueArtifactPublisherCert({
      publisherId: '@acme',
      subjectPublicKeyPem: pubKeys.publicKeyPem,
      allowedIds: ['@acme/*'],
      allowedKinds: ['pack'],
      rootPrivateKeyPem: rootKeys.privateKeyPem,
    })
    const pack = {
      meta: { uacp: '0.6.0', kind: 'pack', id: '@acme/starter', name: 'Starter Pack', version: '1.0.0' },
      license: 'MIT',
      primitives: [],
    }
    const signed = signArtifact(pack, { privateKeyPem: pubKeys.privateKeyPem, publisherCert: cert })
    assert.equal(verifyArtifact(signed, { rootPublicKeyPem: rootKeys.publicKeyPem }).valid, true)

    const wrongKind = signArtifact({ meta: { kind: 'policy', id: '@acme/p', version: '1.0.0' } }, { privateKeyPem: pubKeys.privateKeyPem, publisherCert: cert })
    assert.equal(verifyArtifact(wrongKind, { rootPublicKeyPem: rootKeys.publicKeyPem }).valid, false)
  })

  test('evaluates high-risk capabilities', () => {
    const res = evaluateFlpCapabilities({
      actions: [{ side_effects: ['network', 'file_write'] }],
      meta: { contributes: { tools: [{ side_effects: ['secret_access'] }] } },
    })
    assert.equal(res.requiresWarning, true)
    assert.ok(res.highRisk.includes('network'))
  })
})
