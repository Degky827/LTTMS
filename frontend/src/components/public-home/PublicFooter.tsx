import React from 'react'
import Link from 'next/link'
import { Logo } from '@/components/shared/Logo'
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher'
import { useLanguage } from '@/contexts/LanguageContext'

export const PublicFooter: React.FC = () => {
  const { t } = useLanguage()

  return (
    <footer className="bg-lake-dark text-white border-t border-lake/30 transition-colors select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-10 lg:gap-8">
          {/* Brand & About (Span 2 cols on lg) */}
          <div className="lg:col-span-2">
            <Logo variant="full" theme="dark" className="mb-4" />
            <p className="text-xs sm:text-sm text-lake-light/85 leading-relaxed max-w-sm mb-6 font-normal">
              {t(
                'footer.about',
                'Integrated Lake Tana Eco-Tourism & Booking Marketplace. Promoting sustainable community tourism, cultural heritage preservation, and seamless visitor experiences in Bahir Dar, Ethiopia.'
              )}
            </p>

            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-eco/20 border border-eco/40 text-xs text-eco-light font-medium shadow-sm">
              <span className="w-2 h-2 rounded-full bg-eco animate-pulse" />
              <span>{t('eco.badge', 'UNESCO Biosphere Reserve')}</span>
            </div>
          </div>

          {/* Column 2: Explore */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber mb-4 font-heading">
              {t('footer.exploreTitle', 'Explore')}
            </h4>
            <ul className="space-y-3 text-xs">
              <li>
                <Link href="/explore" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.explore', 'Explore')}
                </Link>
              </li>
              <li>
                <Link href="/destinations" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('home.allDestinations', 'All Destinations')}
                </Link>
              </li>
              <li>
                <Link href="/vendors" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.vendors', 'Vendors')}
                </Link>
              </li>
              <li>
                <Link href="/rentals" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.rentals', 'Rentals')}
                </Link>
              </li>
              <li>
                <Link href="/fish" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.fishMarket', 'Fish Market')}
                </Link>
              </li>
              <li>
                <Link href="/eco-tourism" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.ecoTourism', 'Eco-Tourism')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: For Vendors */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber mb-4 font-heading">
              {t('footer.forVendorsTitle', 'For Vendors')}
            </h4>
            <ul className="space-y-3 text-xs">
              <li>
                <Link href="/vendor/register" className="text-amber hover:text-white hover:underline font-semibold transition-colors">
                  {t('footer.becomeVendor', 'Become a Vendor')}
                </Link>
              </li>
              <li>
                <Link href="/eco-tourism" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.vendorGuidelines', 'Vendor Guidelines')}
                </Link>
              </li>
              <li>
                <Link href="/vendor/eco-badge" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.ecoBadgeApplication', 'Eco-Badge Application')}
                </Link>
              </li>
              <li>
                <Link href="/vendor/login" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.vendorPortal', 'Vendor Partner Portal')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 4: Support */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber mb-4 font-heading">
              {t('footer.supportTitle', 'Support')}
            </h4>
            <ul className="space-y-3 text-xs">
              <li>
                <Link href="/contact" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.contactUs', 'Contact')}
                </Link>
              </li>
              <li>
                <Link href="/about" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('nav.aboutLakeTana', 'About Lake Tana')}
                </Link>
              </li>
              <li>
                <Link href="/history" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.biosphereHistory', 'Biosphere Reserve History')}
                </Link>
              </li>
              <li>
                <Link href="/faq" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.faq', 'FAQ')}
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.privacyNotice', 'Privacy Notice')}
                </Link>
              </li>
              <li>
                <Link href="/terms" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.terms', 'Terms')}
                </Link>
              </li>
              <li>
                <Link href="/booking/lookup" className="text-lake-light/85 hover:text-white hover:underline transition-colors">
                  {t('footer.manageBooking', 'Manage Guest Booking')}
                </Link>
              </li>
              <li className="pt-2 border-t border-white/10">
                <span className="block text-lake-light/70 text-[11px]">
                  {t('footer.address', 'Bahir Dar, Amhara Region, Ethiopia')}
                </span>
                <a
                  href="mailto:support@laketana-tourism.com"
                  className="block text-amber hover:underline text-[11px] mt-1 font-semibold"
                >
                  {t('footer.email', 'support@laketana-tourism.com')}
                </a>
              </li>
            </ul>
          </div>

          {/* Column 5: Language */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber mb-4 font-heading">
              {t('footer.languageTitle', 'Language')}
            </h4>
            <LanguageSwitcher />
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-white/15 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-lake-light/80">
          <div className="space-y-1 text-center md:text-left">
            <div>
              © {new Date().getFullYear()} {t('footer.copyright', 'Lake Tana Tourism Management System (LTTMS). All rights reserved.')}
            </div>
            <p className="text-[11px] text-amber/90 font-semibold">
              {t('footer.paymentProviderNotice', 'Payments are processed by a licensed Ethiopian payment provider.')}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-md bg-white/10 border border-white/15 text-[11px] font-bold text-white tracking-wider">
              telebirr
            </span>
            <span className="px-2.5 py-1 rounded-md bg-white/10 border border-white/15 text-[11px] font-bold text-white tracking-wider">
              CBE Birr
            </span>
            <span className="px-2.5 py-1 rounded-md bg-white/10 border border-white/15 text-[11px] font-bold text-white tracking-wider">
              Chapa
            </span>
            <span className="px-2.5 py-1 rounded-md bg-white/10 border border-white/15 text-[11px] font-bold text-white tracking-wider">
              Cards
            </span>
          </div>
        </div>
      </div>
    </footer>
  )
}
