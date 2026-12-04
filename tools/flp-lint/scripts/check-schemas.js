#!/usr/bin/env node
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SCHEMA_DIR = join(ROOT, 'schema')

export function compileAllSchemas() {
  const ajv = new Ajv2020({ allErrors: true, strict: false })
  addFormats(ajv)
  const files = readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.json')).sort()
  const loaded = files.map((f) => ({ file: f, schema: JSON.parse(readFileSync(join(SCHEMA_DIR, f), 'utf8')) }))
  for (const { schema } of loaded) ajv.addSchema(schema)
  for (const { file, schema } of loaded) {
    const key = schema.$id || file
    const validate = ajv.getSchema(key) || ajv.compile(schema)
    if (typeof validate !== 'function') throw new Error(`Failed to compile ${file}`)
  }
  return files
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const files = compileAllSchemas()
  console.log(`check-schemas: compiled ${files.length} schema(s) cleanly.`)
}
