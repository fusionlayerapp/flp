// FLP Artifact Cryptographic Signing (single scheme: SHA-384, top-level signature/signedAt/publisherCert)

import crypto from 'node:crypto'

export const ARTIFACT_SIG_DOMAIN = 'FLP-ARTIFACT-SIG\n'
export const ARTIFACT_PUBCERT_DOMAIN = 'FLP-ARTIFACT-PUBCERT\n'
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const MAX_CLOCK_SKEW_MS = 5 * 60_000

export const HIGH_RISK_CAPABILITIES = new Set([
  'network',
  'file_write',
  'database_write',
  'process',
  'secret_access',
])

function canonicalizeValue(val) {
  if (val === null || typeof val !== 'object') return val
  if (Array.isArray(val)) return val.map(canonicalizeValue)
  const sorted = Object.create(null)
  for (const key of Object.keys(val).sort()) {
    if (val[key] !== undefined) {
      sorted[key] = canonicalizeValue(val[key])
    }
  }
  return sorted
}

function stripSignatures(doc) {
  if (!doc || typeof doc !== 'object') return {}
  const { signature: _s, publisherCert: _pc, signedAt: _sa, ...rest } = doc
  if (rest.meta && typeof rest.meta === 'object') {
    const { signature: _ms, publisherCert: _mpc, signedAt: _msa, ...metaRest } = rest.meta
    rest.meta = metaRest
  }
  return rest
}

function isIsoUtc(value) {
  return typeof value === 'string' && ISO_UTC_RE.test(value) && !Number.isNaN(Date.parse(value))
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

function pickConsistent(doc, field) {
  const top = doc[field]
  const metaObj = doc.meta && typeof doc.meta === 'object' ? doc.meta[field] : undefined
  if (top !== undefined && metaObj !== undefined && top !== metaObj) return { conflict: true }
  return { value: String(metaObj ?? top ?? '') }
}

export function computeCanonicalArtifactDigest(doc, { signedAt = null } = {}) {
  const clean = canonicalizeValue(stripSignatures(doc))
  const bodyJson = JSON.stringify(clean)
  const tsPart = signedAt ? `\nsignedAt:${signedAt}` : ''
  return crypto
    .createHash('sha384')
    .update(ARTIFACT_SIG_DOMAIN + bodyJson + tsPart, 'utf8')
    .digest()
}

export function generateFlpEd25519KeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }
}

export function issueArtifactPublisherCert({
  subjectPublicKeyPem,
  publisherId,
  allowedIds = ['*'],
  allowedKinds = ['*'],
  allowedCapabilities = ['*'],
  notBefore = new Date().toISOString(),
  notAfter = new Date(Date.now() + 365 * 86400_000).toISOString(),
  rootPrivateKeyPem,
}) {
  const certBody = {
    version: 1,
    publisherId: String(publisherId),
    subjectPublicKeyPem: String(subjectPublicKeyPem).trim(),
    allowedIds,
    allowedKinds,
    allowedCapabilities,
    notBefore,
    notAfter,
  }
  const payload = Buffer.from(ARTIFACT_PUBCERT_DOMAIN + JSON.stringify(canonicalizeValue(certBody)), 'utf8')
  const signature = crypto.sign(null, payload, rootPrivateKeyPem).toString('base64')
  return { ...certBody, signature }
}

export function verifyArtifactPublisherCert(cert, rootPublicKeyPem, { referenceTime = null } = {}) {
  if (
    !cert || typeof cert !== 'object' || cert.version !== 1
    || typeof cert.signature !== 'string' || typeof cert.subjectPublicKeyPem !== 'string'
    || typeof cert.publisherId !== 'string' || !cert.publisherId
    || !isStringArray(cert.allowedIds) || !isStringArray(cert.allowedKinds) || !isStringArray(cert.allowedCapabilities)
    || !isIsoUtc(cert.notBefore) || !isIsoUtc(cert.notAfter)
  ) {
    return { valid: false, reason: 'Malformed publisher certificate' }
  }
  try {
    const { signature, ...certBody } = cert
    const payload = Buffer.from(ARTIFACT_PUBCERT_DOMAIN + JSON.stringify(canonicalizeValue(certBody)), 'utf8')
    const sigOk = crypto.verify(null, payload, rootPublicKeyPem, Buffer.from(signature, 'base64'))
    if (!sigOk) return { valid: false, reason: 'Invalid publisher certificate signature' }

    const checkTs = referenceTime ? new Date(referenceTime).getTime() : Date.now()
    if (Number.isNaN(checkTs)) return { valid: false, reason: 'Invalid timestamp' }
    if (checkTs < Date.parse(cert.notBefore)) {
      return { valid: false, reason: 'Publisher certificate not yet valid' }
    }
    if (checkTs > Date.parse(cert.notAfter)) {
      return { valid: false, reason: 'Publisher certificate expired at signing time' }
    }
    return { valid: true, publisherId: cert.publisherId }
  } catch (err) {
    return { valid: false, reason: err.message }
  }
}

export function signArtifact(doc, {
  privateKeyPem,
  publisherCert = null,
  signedAt = new Date().toISOString(),
} = {}) {
  const digest = computeCanonicalArtifactDigest(doc, { signedAt })
  const signature = crypto.sign(null, digest, privateKeyPem).toString('base64')
  const result = {
    ...stripSignatures(doc),
    signedAt,
    signature,
  }
  if (publisherCert) {
    result.publisherCert = publisherCert
  }
  return result
}

export function evaluateFlpCapabilities(doc) {
  const capabilities = new Set()
  for (const act of doc?.actions || []) {
    for (const se of act?.side_effects || []) capabilities.add(se)
  }
  for (const tool of doc?.meta?.contributes?.tools || []) {
    for (const se of tool?.side_effects || []) capabilities.add(se)
  }
  for (const cap of doc?.meta?.capabilities || []) capabilities.add(String(cap))
  const highRisk = [...capabilities].filter((c) => HIGH_RISK_CAPABILITIES.has(c))
  return {
    capabilities: [...capabilities],
    highRisk,
    requiresWarning: highRisk.length > 0,
  }
}

export function verifyArtifact(signedDoc, { rootPublicKeyPem, now = Date.now() }) {
  try {
    if (!signedDoc || typeof signedDoc !== 'object' || typeof signedDoc.signature !== 'string' || !signedDoc.signature) {
      return { valid: false, reason: 'Missing signature' }
    }
    const signedAt = signedDoc.signedAt
    if (!isIsoUtc(signedAt)) {
      return { valid: false, reason: 'signedAt must be an ISO-8601 UTC timestamp' }
    }
    if (Date.parse(signedAt) > now + MAX_CLOCK_SKEW_MS) {
      return { valid: false, reason: 'signedAt is in the future' }
    }
    const id = pickConsistent(signedDoc, 'id')
    const kind = pickConsistent(signedDoc, 'kind')
    if (id.conflict || kind.conflict) {
      return { valid: false, reason: 'Top-level and meta id/kind disagree' }
    }

    const digest = computeCanonicalArtifactDigest(signedDoc, { signedAt })
    const sigBuf = Buffer.from(signedDoc.signature, 'base64')

    if (signedDoc.publisherCert) {
      const certCheck = verifyArtifactPublisherCert(signedDoc.publisherCert, rootPublicKeyPem, { referenceTime: signedAt })
      if (!certCheck.valid) {
        return { valid: false, reason: `Publisher certificate rejected: ${certCheck.reason}` }
      }
      // signedAt is chosen by the signer, so a leaked expired key could backdate it; also check the verifier's clock.
      if (now > Date.parse(signedDoc.publisherCert.notAfter)) {
        return { valid: false, reason: 'Publisher certificate rejected: Publisher certificate expired' }
      }
      const cert = signedDoc.publisherCert
      const artifactId = id.value
      const artifactKind = kind.value.toLowerCase()

      if (!cert.allowedIds.includes('*')) {
        const idAllowed = cert.allowedIds.some((pattern) => {
          if (pattern === artifactId) return true
          if (pattern.endsWith('*')) return artifactId.startsWith(pattern.slice(0, -1))
          return false
        })
        if (!idAllowed) {
          return { valid: false, reason: `Publisher "${cert.publisherId}" is not authorized to sign artifact ID "${artifactId}"` }
        }
      }

      if (!cert.allowedKinds.includes('*')) {
        if (!cert.allowedKinds.map((k) => String(k).toLowerCase()).includes(artifactKind)) {
          return { valid: false, reason: `Publisher "${cert.publisherId}" is not authorized to sign kind "${artifactKind}"` }
        }
      }

      const reqCaps = evaluateFlpCapabilities(signedDoc).capabilities
      if (!cert.allowedCapabilities.includes('*')) {
        for (const reqCap of reqCaps) {
          if (!cert.allowedCapabilities.includes(reqCap)) {
            return { valid: false, reason: `Artifact requires capability "${reqCap}" outside publisher certificate scope` }
          }
        }
      }

      const sigOk = crypto.verify(null, digest, cert.subjectPublicKeyPem, sigBuf)
      if (!sigOk) {
        return { valid: false, reason: 'Artifact signature mismatch against publisher certificate key' }
      }
      return {
        valid: true,
        trustedBy: 'publisherCert',
        publisherId: cert.publisherId,
        signedAt,
        capabilities: reqCaps,
      }
    }

    const directOk = crypto.verify(null, digest, rootPublicKeyPem, sigBuf)
    if (!directOk) {
      return { valid: false, reason: 'Self-signed or untrusted artifact without a valid publisherCert' }
    }
    return {
      valid: true,
      trustedBy: 'root',
      publisherId: 'fusionlayer-official',
      signedAt,
      capabilities: evaluateFlpCapabilities(signedDoc).capabilities,
    }
  } catch (err) {
    return { valid: false, reason: err.message }
  }
}
