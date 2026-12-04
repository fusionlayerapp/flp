import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { compileAllSchemas } from '../scripts/check-schemas.js'
import { lint } from './lint.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const EXPECTED_UACP_VERSION = '0.6.0'

function walkYml(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkYml(full))
    else if (entry.name.endsWith('.yml')) out.push(full)
  }
  return out.sort()
}

test('every schema compiles', () => {
  const files = compileAllSchemas()
  assert.ok(files.length >= 10)
})

test('every example passes the linter', () => {
  const files = walkYml(join(ROOT, 'examples'))
  assert.ok(files.length > 0)
  for (const f of files) {
    const res = lint(f)
    assert.equal(res.ok, true, `${f}: ${JSON.stringify(res.errors)}`)
  }
})

test('no example declares a UACP version other than 0.6.0', () => {
  const files = walkYml(join(ROOT, 'examples'))
  for (const f of files) {
    const doc = yaml.load(readFileSync(f, 'utf8'))
    if (doc && doc.meta && doc.meta.uacp !== undefined) {
      assert.equal(doc.meta.uacp, EXPECTED_UACP_VERSION, `${f} declared uacp=${doc.meta.uacp}`)
    }
  }
})
