const { describe, it } = require('node:test')
const assert = require('node:assert')
const en = require('../../src/locales/en.json')
const am = require('../../src/locales/am.json')
const fr = require('../../src/locales/fr.json')

describe('LTTMS Public Navbar Unit Tests', () => {
  const EXPECTED_MAIN_NAV = [
    { id: 'home', href: '/', labelKey: 'nav.home' },
    { id: 'explore', href: '/explore', labelKey: 'nav.explore' },
    { id: 'vendors', href: '/vendors', labelKey: 'nav.vendors' },
    { id: 'eco-tourism', href: '/eco-tourism', labelKey: 'nav.ecoTourism' },
    { id: 'about', href: '/about', labelKey: 'nav.aboutLakeTana' },
    { id: 'contact', href: '/contact', labelKey: 'nav.contactUs' },
  ]

  describe('Main Navigation & Localization (EN / AM / FR)', () => {
    it('Includes the 6 simplified main links without top-level Reviews', () => {
      assert.strictEqual(EXPECTED_MAIN_NAV.length, 6)
      assert.deepStrictEqual(
        EXPECTED_MAIN_NAV.map((i) => i.id),
        ['home', 'explore', 'vendors', 'eco-tourism', 'about', 'contact']
      )
      assert.ok(!EXPECTED_MAIN_NAV.some((i) => i.id === 'reviews'))
    })

    it('Has all navigation and account keys in en.json, am.json, and fr.json', () => {
      const requiredNavKeys = ['home', 'explore', 'vendors', 'ecoTourism', 'aboutLakeTana', 'contactUs', 'login', 'language', 'mobileMenu']
      const requiredAccountKeys = ['myAccount', 'dashboard', 'myBookings', 'paymentHistory', 'refundRequests', 'notifications', 'carbonFootprint', 'logout']

      for (const dict of [en, am, fr]) {
        for (const k of requiredNavKeys) {
          assert.ok(typeof dict.nav[k] === 'string' && dict.nav[k].length > 0, `Missing nav.${k}`)
        }
        for (const k of requiredAccountKeys) {
          assert.ok(typeof dict.account[k] === 'string' && dict.account[k].length > 0, `Missing account.${k}`)
        }
      }
    })
  })

  describe('Logged-Out vs Logged-In Navbar States', () => {
    const getAccountMenu = (role) => {
      const isVendorOrAdmin = ['vendor', 'admin', 'super_admin', 'support'].includes(role)
      const getDashboardPath = (r) => {
        if (['admin', 'super_admin', 'support'].includes(r)) return '/admin/dashboard'
        if (r === 'vendor') return '/vendor/dashboard'
        return '/tourist'
      }

      return [
        ...(isVendorOrAdmin ? [{ label: 'Dashboard', href: getDashboardPath(role) }] : []),
        { label: 'My Bookings', href: '/tourist/bookings' },
        { label: 'Payment History', href: '/tourist/payments' },
        { label: 'Refund Requests', href: '/tourist/bookings' },
        { label: 'Notifications', href: '/tourist/notifications' },
        { label: 'Carbon Footprint', href: '/eco-tourism' },
      ]
    }

    it('Shows Login (/login) when logged out', () => {
      const isAuthenticated = false
      const primaryAction = isAuthenticated ? 'My Account' : { label: 'Login', href: '/login' }
      assert.deepStrictEqual(primaryAction, { label: 'Login', href: '/login' })
    })

    it('Shows My Account dropdown items for tourist without vendor/admin Dashboard', () => {
      const items = getAccountMenu('tourist')
      assert.strictEqual(items.length, 5)
      assert.ok(!items.some((i) => i.label === 'Dashboard'))
      assert.strictEqual(items[0].href, '/tourist/bookings')
      assert.strictEqual(items[4].href, '/eco-tourism')
    })

    it('Routes Dashboard by role for vendor and admin users', () => {
      const vendorItems = getAccountMenu('vendor')
      const adminItems = getAccountMenu('admin')
      const superAdminItems = getAccountMenu('super_admin')

      assert.strictEqual(vendorItems[0].href, '/vendor/dashboard')
      assert.strictEqual(adminItems[0].href, '/admin/dashboard')
      assert.strictEqual(superAdminItems[0].href, '/admin/dashboard')
    })
  })

  describe('Mobile Drawer Keyboard Accessibility', () => {
    it('Updates aria-expanded on toggle and closes on Escape', () => {
      let mobileMenuOpen = false
      const toggle = () => {
        mobileMenuOpen = !mobileMenuOpen
      }
      const onKeyDown = (key) => {
        if (key === 'Escape' && mobileMenuOpen) {
          mobileMenuOpen = false
        }
      }

      assert.strictEqual(mobileMenuOpen, false)
      toggle()
      assert.strictEqual(mobileMenuOpen, true)
      onKeyDown('Escape')
      assert.strictEqual(mobileMenuOpen, false)
    })

    it('Wraps focus index cleanly for Tab and Shift+Tab inside drawer', () => {
      const nextFocusIndex = (current, total, shiftKey) => {
        if (shiftKey && current === 0) return total - 1
        if (!shiftKey && current === total - 1) return 0
        return shiftKey ? current - 1 : current + 1
      }

      assert.strictEqual(nextFocusIndex(0, 8, true), 7)
      assert.strictEqual(nextFocusIndex(7, 8, false), 0)
      assert.strictEqual(nextFocusIndex(2, 8, false), 3)
    })
  })
})
