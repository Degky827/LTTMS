const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const en = require('../../src/locales/en.json')
const am = require('../../src/locales/am.json')
const fr = require('../../src/locales/fr.json')

const componentsDir = path.resolve(__dirname, '../../src/components/services')

test('ServiceCard: component source uses LanguageContext, Image fallback, RatingStars, EcoBadgeChip, and Skeleton', () => {
  const src = fs.readFileSync(path.join(componentsDir, 'ServiceCard.tsx'), 'utf8')
  assert.ok(src.includes('useLanguage'), 'ServiceCard must use LanguageContext')
  assert.ok(src.includes('RatingStars'), 'ServiceCard must render RatingStars')
  assert.ok(src.includes('EcoBadgeChip'), 'ServiceCard must render EcoBadgeChip')
  assert.ok(src.includes('ServiceCardSkeleton'), 'ServiceCard must export ServiceCardSkeleton')
  assert.ok(src.includes('/services/'), 'ServiceCard must link to /services/[slug]')
  assert.ok(!/#[0-9a-fA-F]{3,6}/.test(src), 'ServiceCard must not hard-code hex colors')
})

test('EcoBadgeChip: component source uses eco color tokens, aria-label, and all tier locale keys exist', () => {
  const src = fs.readFileSync(path.join(componentsDir, 'EcoBadgeChip.tsx'), 'utf8')
  assert.ok(src.includes('bg-eco-light'), 'EcoBadgeChip must use bg-eco-light token')
  assert.ok(src.includes('text-eco'), 'EcoBadgeChip must use text-eco token')
  assert.ok(src.includes('aria-label={ariaLabel}'), 'EcoBadgeChip must set accessible aria-label')
  assert.ok(!/#[0-9a-fA-F]{3,6}/.test(src), 'EcoBadgeChip must not hard-code hex colors')

  for (const locale of [en, am, fr]) {
    assert.ok(locale.servicesComponents.ecoCertified)
    assert.ok(locale.servicesComponents.tierBronze)
    assert.ok(locale.servicesComponents.tierSilver)
    assert.ok(locale.servicesComponents.tierGold)
    assert.ok(locale.servicesComponents.tierPlatinum)
    assert.ok(locale.servicesComponents.ecoBadgeAria)
  }
})

test('FilterPanel: open/close bottom sheet, Escape key, focus trap, and clear-all behavior are wired', () => {
  const src = fs.readFileSync(path.join(componentsDir, 'FilterPanel.tsx'), 'utf8')
  assert.ok(src.includes('role="dialog"'), 'Mobile filter sheet must have role="dialog"')
  assert.ok(src.includes('aria-modal="true"'), 'Mobile filter sheet must have aria-modal="true"')
  assert.ok(src.includes("e.key === 'Escape'"), 'FilterPanel must close on Escape')
  assert.ok(src.includes("e.key === 'Tab'"), 'FilterPanel must trap Tab focus')
  assert.ok(src.includes('setMobileOpen(true)'), 'FilterPanel must open mobile sheet')
  assert.ok(src.includes('setMobileOpen(false)'), 'FilterPanel must close mobile sheet')
  assert.ok(src.includes('handleClear'), 'FilterPanel must support clear all')
  assert.ok(src.includes('<Chip'), 'FilterPanel must render active filter chips')
  assert.ok(!/#[0-9a-fA-F]{3,6}/.test(src), 'FilterPanel must not hard-code hex colors')
})

test('All new service components use Tailwind tokens only (no hard-coded hex colors)', () => {
  const files = fs.readdirSync(componentsDir).filter((f) => f.endsWith('.tsx'))
  assert.equal(files.length, 8, 'Expected 8 component files in src/components/services')
  for (const file of files) {
    const src = fs.readFileSync(path.join(componentsDir, file), 'utf8')
    assert.ok(!/#[0-9a-fA-F]{3,6}/.test(src), `${file} must not contain hard-coded hex colors`)
  }
})
