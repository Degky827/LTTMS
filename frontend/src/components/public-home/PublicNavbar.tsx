import React, { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher'
import { cn } from '@/lib/utils/cn'

interface NavLinkItem {
  id: string
  href: string
  labelKey: string
  fallback: string
}

export const MAIN_NAV_ITEMS: NavLinkItem[] = [
  { id: 'explore', href: '/explore', labelKey: 'nav.explore', fallback: 'Explore' },
  { id: 'rentals', href: '/rentals', labelKey: 'nav.rentals', fallback: 'Rentals' },
  { id: 'fish-market', href: '/fish', labelKey: 'nav.fishMarket', fallback: 'Fish Market' },
  { id: 'eco-badges', href: '/eco-tourism', labelKey: 'nav.ecoBadges', fallback: 'Eco-Badges' },
  { id: 'how-it-works', href: '/#how-it-works', labelKey: 'nav.howItWorks', fallback: 'How it works' },
  { id: 'for-vendors', href: '/vendor/register', labelKey: 'nav.forVendors', fallback: 'For Vendors' },
]

export function getRoleDashboardPath(role?: string): string {
  if (role === 'admin') {
    return '/admin/dashboard'
  }
  if (role === 'vendor') {
    return '/vendor/dashboard'
  }
  return '/tourist'
}

export const PublicNavbar: React.FC = () => {
  const router = useRouter()
  const { user, isAuthenticated, isLoading, logout } = useAuth()
  const { t } = useLanguage()

  const [scrolled, setScrolled] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)

  const accountDropdownRef = useRef<HTMLDivElement>(null)
  const mobileDrawerRef = useRef<HTMLDivElement>(null)
  const mobileToggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 15)
    window.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // Close account dropdown on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (accountDropdownRef.current && !accountDropdownRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false)
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false)
      }
    }
    if (accountMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [accountMenuOpen])

  // Keyboard accessibility for mobile drawer: Escape closes & focus trap
  useEffect(() => {
    if (!mobileMenuOpen) return
    const drawer = mobileDrawerRef.current
    if (!drawer) return

    const focusableSelector =
      'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const focusables = Array.from(drawer.querySelectorAll<HTMLElement>(focusableSelector))
    const firstFocusable = focusables[0]
    const lastFocusable = focusables[focusables.length - 1]
    firstFocusable?.focus()

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMobileMenuOpen(false)
        mobileToggleRef.current?.focus()
        return
      }
      if (e.key === 'Tab' && focusables.length > 0) {
        if (e.shiftKey && document.activeElement === firstFocusable) {
          e.preventDefault()
          lastFocusable?.focus()
        } else if (!e.shiftKey && document.activeElement === lastFocusable) {
          e.preventDefault()
          firstFocusable?.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [mobileMenuOpen])

  // Close menus on route change
  useEffect(() => {
    setMobileMenuOpen(false)
    setAccountMenuOpen(false)
  }, [router.asPath])

  const isVendorOrAdmin =
    user?.role === 'vendor' ||
    user?.role === 'admin'

  const userInitial = (user?.name || user?.email || 'U').charAt(0).toUpperCase()

  const accountItems =
    user?.role === 'admin'
      ? [
          {
            href: '/admin/dashboard',
            label: t('account.dashboard', 'Dashboard'),
          },
          {
            href: '/vendor/dashboard',
            label: 'Vendor Portal',
          },
          {
            href: '/tourist',
            label: 'Tourist Portal',
          },
          {
            href: '/admin/settings',
            label: t('account.profile', 'Profile'),
          },
        ]
      : isVendorOrAdmin
      ? [
          {
            href: getRoleDashboardPath(user?.role),
            label: t('account.dashboard', 'Dashboard'),
          },
          {
            href: '/vendor/profile',
            label: t('account.profile', 'Profile'),
          },
        ]
      : [
          { href: '/tourist', label: t('account.dashboard', 'Dashboard') },
          { href: '/tourist/bookings', label: t('account.myBookings', 'My Bookings') },
          { href: '/tourist/payments', label: t('account.paymentHistory', 'Payment History') },
          { href: '/tourist/notifications', label: t('account.notifications', 'Notifications') },
          { href: '/tourist/profile', label: t('account.profile', 'Profile') },
          { href: '/eco-tourism', label: t('account.carbonFootprint', 'Carbon Footprint') },
        ]

  return (
    <header
      className={cn(
        'sticky top-0 z-50 w-full transition-all duration-300 select-none bg-white dark:bg-surface border-b border-surface-border/70',
        scrolled
          ? 'bg-white/95 dark:bg-surface/95 backdrop-blur-md shadow-card py-1.5 lg:py-2'
          : 'py-2 lg:py-3'
      )}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 h-12 lg:h-auto">
        {/* Left: LTTMS Logo */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 group rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 lg:w-10 lg:h-10 flex-shrink-0 transition-transform duration-200 group-hover:scale-105">
            <svg
              className="w-full h-full"
              viewBox="0 0 48 48"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <circle cx="27" cy="19" r="11" fill="#E9A23B" opacity="0.95" />
              <path d="M12 15L15 21H9L12 15Z" fill="#2E7D4F" />
              <path d="M12 19L16 26H8L12 19Z" fill="#2E7D4F" />
              <path d="M19 11L23 18H15L19 11Z" fill="#244B3A" />
              <path d="M19 16L24 24H14L19 16Z" fill="#244B3A" />
              <path d="M19 22L25 31H13L19 22Z" fill="#244B3A" />
              <line x1="33" y1="11" x2="33" y2="28" stroke="#78350F" strokeWidth="1.75" strokeLinecap="round" />
              <path d="M33 13L42 26H33V13Z" fill="#E9A23B" />
              <path d="M31 16L25 26H31V16Z" fill="#B7791F" opacity="0.85" />
              <path d="M22 28C25 31 38 31 43 28L40 31.5C35 33 27 33 24 31.5L22 28Z" fill="#78350F" />
              <path d="M2 33C7 31 12 34 17 33C22 32 27 34 32 33C37 32 42 34 46 33" stroke="#0B5D8A" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M5 37.5C10 36 15 38.5 20 37.5C25 36.5 30 38.5 35 37.5C40 36.5 44 38 46 37.5" stroke="#0B5D8A" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
            </svg>
          </div>
          <div className="flex flex-col">
            <span className="text-lg sm:text-xl lg:text-2xl font-black tracking-tight text-text-primary leading-none font-heading">
              LTTMS
            </span>
            <span className="hidden sm:block text-[11px] font-medium text-text-secondary tracking-normal mt-0.5">
              {t('common.lakeTana', 'Lake Tana')}
            </span>
          </div>
        </Link>

        {/* Center: Desktop Navigation Links */}
        <nav aria-label={t('nav.mobileMenu', 'Navigation menu')} className="hidden lg:flex items-center gap-6 xl:gap-7">
          {MAIN_NAV_ITEMS.map((item) => {
            const isActive =
              item.href === '/'
                ? router.pathname === '/'
                : router.pathname.startsWith(item.href)
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  'relative py-2 text-[15px] font-medium transition-colors duration-200 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake whitespace-nowrap',
                  isActive
                    ? 'text-lake font-semibold'
                    : 'text-text-secondary hover:text-lake'
                )}
              >
                <span>{t(item.labelKey, item.fallback)}</span>
                {isActive && (
                  <span className="absolute -bottom-1 left-0 right-0 h-[2.5px] bg-lake rounded-full" />
                )}
              </Link>
            )
          })}
        </nav>

        {/* Right: Language Switcher + Login / My Account */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="hidden lg:block">
            <LanguageSwitcher />
          </div>

{isLoading ? (
            // During initial auth check, show login button
            // This prevents hydration mismatch and showing user profile before verification
            <Link
              href="/login"
              className="inline-flex items-center justify-center min-h-[44px] px-4 sm:px-5 py-2 rounded-full bg-lake hover:bg-lake-dark text-white text-sm font-semibold transition-all shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-lake"
            >
              {t('nav.login', 'Login')}
            </Link>
          ) : isAuthenticated ? (
    // Show account dropdown for authenticated users
    <div ref={accountDropdownRef} className="relative">
      <button
        type="button"
        onClick={() => setAccountMenuOpen((prev) => !prev)}
        aria-expanded={accountMenuOpen}
        aria-haspopup="menu"
        className="inline-flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-full border border-surface-border bg-surface hover:bg-lake-light/50 text-sm font-semibold text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
      >
        <span className="w-7 h-7 rounded-full bg-lake text-white text-xs font-bold flex items-center justify-center shrink-0">
          {userInitial}
        </span>
        <span className="hidden sm:inline">{t('account.myAccount', 'My Account')}</span>
        <svg className="w-4 h-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {accountMenuOpen && (
        <div
          role="menu"
          aria-label={t('account.myAccount', 'My Account')}
          className="absolute right-0 mt-2 w-56 rounded-xl bg-surface border border-surface-border shadow-card-hover py-1.5 z-50"
        >
          <div className="px-4 py-2 border-b border-surface-border">
            <p className="text-xs font-bold text-text-primary truncate">{user?.name || user?.email}</p>
            <p className="text-[11px] text-text-muted uppercase tracking-wider">{user?.role}</p>
          </div>
          {accountItems.map((item, idx) => (
            <Link
              key={`${item.href}-${idx}`}
              href={item.href}
              role="menuitem"
              onClick={() => setAccountMenuOpen(false)}
              className="flex items-center px-4 py-2.5 text-xs font-medium text-text-primary hover:bg-lake-light/60 hover:text-lake-dark focus-visible:outline-none focus-visible:bg-lake-light/60"
            >
              {item.label}
            </Link>
          ))}
          <div className="border-t border-surface-border mt-1 pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false)
                logout()
              }}
              className="w-full text-left px-4 py-2.5 text-xs font-semibold text-danger hover:bg-danger/10 focus-visible:outline-none focus-visible:bg-danger/10"
            >
              {t('account.logout', 'Logout')}
            </button>
          </div>
        </div>
      )}
    </div>
  ) : (
      <div className="hidden sm:inline-flex items-center gap-2">
        <Link
          href="/login"
          className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-full border border-surface-border hover:bg-lake-light/50 text-text-primary text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
        >
          {t('nav.login', 'Log in')}
        </Link>
        <Link
          href="/register"
          className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-full bg-lake hover:bg-lake-dark text-white text-sm font-semibold transition-all shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-lake"
        >
          {t('nav.signUp', 'Sign up')}
        </Link>
      </div>
    )}

          {/* Mobile Hamburger Menu Toggle (< lg) */}
          <button
            ref={mobileToggleRef}
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg text-text-primary hover:text-lake hover:bg-lake-light/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            aria-label={t('nav.mobileMenu', 'Navigation menu')}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
          >
            {mobileMenuOpen ? (
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          id="mobile-nav-drawer"
          ref={mobileDrawerRef}
          role="dialog"
          aria-modal="true"
          aria-label={t('nav.mobileMenu', 'Navigation menu')}
          className="lg:hidden bg-surface border-b border-surface-border shadow-card-hover px-5 py-6 space-y-5"
        >
          <nav className="flex flex-col gap-1">
            {MAIN_NAV_ITEMS.map((item) => {
              const isActive =
                item.href === '/'
                  ? router.pathname === '/'
                  : router.pathname.startsWith(item.href)
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'flex items-center justify-between min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake',
                    isActive
                      ? 'bg-lake-light text-lake-dark font-bold'
                      : 'text-text-primary hover:bg-sand/70'
                  )}
                >
                  <span>{t(item.labelKey, item.fallback)}</span>
                  {isActive && <span className="w-2 h-2 rounded-full bg-lake" />}
                </Link>
              )
            })}
          </nav>

          <div className="pt-4 border-t border-surface-border space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">
                {t('nav.language', 'Language')}
              </span>
              <LanguageSwitcher variant="buttons" />
            </div>

            {isAuthenticated ? (
              <div className="space-y-1.5">
                {accountItems.map((item, idx) => (
                  <Link
                    key={`${item.href}-m-${idx}`}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-text-primary hover:bg-lake-light/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
                  >
                    {item.label}
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false)
                    logout()
                  }}
                  className="w-full min-h-[44px] text-center py-2.5 text-sm font-semibold text-danger hover:bg-danger/10 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                >
                  {t('account.logout', 'Logout')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center min-h-[44px] text-xs font-bold rounded-xl border border-lake text-lake hover:bg-lake-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
                >
                  {t('nav.login', 'Login')}
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center min-h-[44px] text-xs font-bold rounded-xl bg-lake text-white hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
                >
                  {t('nav.getStarted', 'Get Started')}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  )
}
