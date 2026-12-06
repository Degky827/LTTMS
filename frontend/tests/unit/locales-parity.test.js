const { describe, it } = require('node:test')
const assert = require('node:assert')
const en = require('../../src/locales/en.json')
const am = require('../../src/locales/am.json')
const fr = require('../../src/locales/fr.json')

function flattenKeys(obj, prefix = '') {
  const keys = []
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, full))
    } else {
      keys.push(full)
    }
  }
  return keys
}

describe('LTTMS Locale Parity Tests (EN / AM / FR)', () => {
  const enKeys = flattenKeys(en).filter((k) => !k.startsWith('designSystem.'))
  const amKeySet = new Set(flattenKeys(am))
  const frKeySet = new Set(flattenKeys(fr))

  it('am.json contains every key present in en.json (excluding designSystem)', () => {
    const missing = enKeys.filter((k) => !amKeySet.has(k))
    assert.deepStrictEqual(missing, [], `Missing keys in am.json: ${missing.join(', ')}`)
  })

  it('fr.json contains every key present in en.json (excluding designSystem)', () => {
    const missing = enKeys.filter((k) => !frKeySet.has(k))
    assert.deepStrictEqual(missing, [], `Missing keys in fr.json: ${missing.join(', ')}`)
  })
})
