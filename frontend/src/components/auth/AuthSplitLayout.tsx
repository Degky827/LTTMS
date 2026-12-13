import React from 'react'
import Link from 'next/link'
import { Logo } from '@/components/shared/Logo'
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher'
import { useLanguage } from '@/contexts/LanguageContext'

export interface AuthSplitLayoutProps {
  children: React.ReactNode
  panelTitle?: string
  panelSubtitle?: string
  panelFooter?: React.ReactNode
}

export const AuthSplitLayout: React.FC<AuthSplitLayoutProps> = ({
  children,
  panelTitle,
  panelSubtitle,
  panelFooter,
}) => {
  const { t } = useLanguage()

  return (
    <div className="min-h-screen bg-sand/40 dark:bg-surface-dark py-8 sm:py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="w-full max-w-5xl bg-surface border border-surface-border rounded-2xl shadow-card-hover overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Lake Tana Visual Panel (Desktop 2-col layout) */}
        <div className="hidden lg:flex lg:col-span-5 bg-gradient-to-br from-lake-dark via-lake to-eco p-10 text-white flex-col justify-between">
          <div>
            <Link
              href="/"
              className="inline-flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Logo variant="full" theme="dark" href="" />
            </Link>
          </div>

          <div className="space-y-4 my-8">
            <div className="rounded-2xl bg-white/10 border border-white/15 p-5 backdrop-blur-sm">
              <svg
                viewBox="0 0 280 120"
                className="w-full h-28"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <circle cx="220" cy="36" r="22" fill="#E9A23B" opacity="0.9" />
                <path d="M20 82 Q70 50 120 82 T220 82 L260 82 L260 95 L20 95 Z" fill="#2E7D4F" opacity="0.7" />
                <path d="M135 45 L165 82 H135 V45 Z" fill="#F6F1E7" opacity="0.95" />
                <path d="M131 54 L114 82 H131 V54 Z" fill="#E9A23B" opacity="0.85" />
                <path d="M106 84 C122 92 158 92 174 84 L166 93 C148 97 132 97 114 93 Z" fill="#F6F1E7" />
                <path d="M10 100 Q45 94 80 100 T150 100 T220 100 T270 100" stroke="#E3F0F7" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M25 110 Q60 104 95 110 T165 110 T235 110" stroke="#E3F0F7" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
              </svg>
            </div>
            <h2 className="text-xl font-bold font-heading leading-snug">
              {panelTitle || t('home.heroTitle', 'Discover the Timeless Wonder of Lake Tana')}
            </h2>
            <p className="text-xs text-lake-light/90 leading-relaxed">
              {panelSubtitle ||
                t(
                  'auth.signInSubtitle',
                  'Sign in to manage your bookings and eco-adventures'
                )}
            </p>
          </div>

          <div className="text-xs text-lake-light/85 border-t border-white/15 pt-4">
            {panelFooter || t('nav.unescoBanner', 'UNESCO Biosphere Reserve • Lake Tana, Ethiopia')}
          </div>
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-6 lg:justify-end">
            <Link
              href="/"
              className="lg:hidden inline-flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              <Logo variant="compact" href="" />
            </Link>
            <LanguageSwitcher />
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}
