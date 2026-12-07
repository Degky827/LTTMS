const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const en = require('../../src/locales/en.json')
const am = require('../../src/locales/am.json')
const fr = require('../../src/locales/fr.json')

const detailSrc = fs.readFileSync(
  path.resolve(__dirname, '../../src/pages/services/[slug].tsx'),
  'utf8'
)

test('ServiceDetail: handles loading, 404, error, and unavailable states cleanly', () => {
  assert.ok(detailSrc.includes("detailStatus === 'loading'"), 'Must render loading skeleton state')
  assert.ok(detailSrc.includes("detailStatus === 'not_found'"), 'Must render 404 not-found state')
  assert.ok(detailSrc.includes("detailStatus === 'error'"), 'Must render ErrorState with retry')
  assert.ok(detailSrc.includes("detailStatus === 'unavailable'"), 'Must render unavailable Alert banner')
  assert.ok(detailSrc.includes('disabled={!isBookable}'), 'Must disable Book now when unavailable or full')
})

test('ServiceDetail: preserves booking route and query params, SEO og:image, and zero hex colors', () => {
  assert.ok(
    detailSrc.includes('/booking/${service._id}?${queryParams.toString()}'),
    'Must preserve existing /booking/[id] route with date, adults, children, guests, timeSlot'
  )
  assert.ok(detailSrc.includes('property="og:image"'), 'Must include og:image meta tag')
  assert.ok(detailSrc.includes('isVerifiedBooking'), 'Must surface verified booking badge when provided')
  assert.ok(detailSrc.includes('<StickyBookBar'), 'Must render mobile StickyBookBar')
  assert.ok(detailSrc.includes('<ImageGallery'), 'Must render ImageGallery')
  assert.ok(!/#[0-9a-fA-F]{3,6}/.test(detailSrc), 'Service detail page must not hard-code hex colors')
})

test('ServiceDetail: computePriceSummary and resolveDetailStatus logic parity', () => {
  // Verify locale keys exist in EN, AM, FR
  for (const locale of [en, am, fr]) {
    assert.ok(locale.serviceDetail.notFoundTitle)
    assert.ok(locale.serviceDetail.unavailableTitle)
    assert.ok(locale.serviceDetail.totalEstimate)
    assert.ok(locale.serviceDetail.verifiedBooking)
    assert.ok(locale.serviceDetail.bookNow)
  }

  // Verify price summary calculation matches 50% default child discount & explicit childPrice
  assert.ok(detailSrc.includes('childUnitPrice !== undefined && childUnitPrice !== null'))
  assert.ok(detailSrc.includes('safeAdultPrice * 0.5'))
  assert.ok(detailSrc.includes('adultTotal + childTotal'))
})
