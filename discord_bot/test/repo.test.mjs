import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const textExtensions = new Set(['.mjs', '.js', '.json', '.yaml', '.yml', '.css', '.html', '.md'])

function files(directory) {
  return readdirSync(directory).flatMap((name) => {
    if (name === 'node_modules') return []
    const path = join(directory, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

test('aucun fichier texte ne commence par un BOM (il casse package.json et les métadonnées HA)', () => {
  const offenders = files(root)
    .filter((path) => textExtensions.has(extname(path)))
    .filter((path) => readFileSync(path).subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])))
  assert.deepEqual(offenders, [])
})

test('la version de package.json et celle de config.yaml sont identiques', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const config = readFileSync(join(root, 'config.yaml'), 'utf8')
  const version = /^version: "(\d+\.\d+\.\d+)"$/m.exec(config)?.[1]
  assert.ok(version, 'config.yaml doit contenir version: "x.y.z"')
  assert.equal(pkg.version, version)
})
