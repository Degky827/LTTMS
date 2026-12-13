import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLanguage } from '@/contexts/LanguageContext'

const CONSENT_STORAGE_KEY = 'lttms_cookie_consent'

export interface ConsentChoice {
  essential: boolean
  preferences: boolean
  decidedAt: string
}

export const CookieConsentBanner: React.FC = () => {
  const { language } = useLanguage()
  const isAm = language === 'am'
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const existing = localStorage.getItem(CONSENT_STORAGE_KEY)
      if (!existing) {
        setVisible(true)
      }
    } catch {
      setVisible(true)
    }
  }, [])

  const saveConsent = (preferences: boolean) => {
    const choice: ConsentChoice = {
      essential: true,
      preferences,
      decidedAt: new Date().toISOString(),
    }
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(choice))
    } catch {
      // ignore storage errors
    }
    setVisible(false)
  }

  if (!visible) return null

  return (
    <aside
      role="dialog"
      aria-live="polite"
      aria-label={isAm ? 'የግላዊነት እና የኩኪ ፈቃድ' : 'Privacy and Cookie Consent'}
      className="fixed bottom-4 left-4 right-4 z-50 max-w-4xl mx-auto rounded-2xl bg-white dark:bg-[#132620] border border-surface-border shadow-2xl p-4 sm:p-5"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1 text-xs sm:text-sm text-text-secondary">
          <p className="font-bold text-text-primary">
            {isAm
              ? 'የእርስዎ ግላዊነት (አዋጅ 1321/2024)'
              : 'Your Privacy (Proclamation 1321/2024)'}
          </p>
          <p className="leading-relaxed">
            {isAm
              ? 'መድረኩ ቋንቋ እና የቦታ ማስያዝ ሂደትን ለማስቀመጥ አስፈላጊ ማከማቻን ይጠቀማል። ያለ እርስዎ ፈቃድ ምንም የውጭ ክትትል ወይም ትንታኔ አይሰራም።'
              : 'We use essential storage for your language choice and booking session. No foreign analytics or tracking runs before your consent.'}{' '}
            <Link href="/privacy" className="text-lake font-semibold hover:underline">
              {isAm ? 'የግላዊነት ማስታወቂያ' : 'Privacy Notice'}
            </Link>
            {' • '}
            <Link href="/terms" className="text-lake font-semibold hover:underline">
              {isAm ? 'ውሎች' : 'Terms'}
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => saveConsent(false)}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-surface-border bg-surface-muted hover:bg-gray-100 text-xs font-bold text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          >
            {isAm ? 'አስፈላጊ ብቻ' : 'Essential only'}
          </button>
          <button
            type="button"
            onClick={() => saveConsent(true)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-lake hover:bg-lake-dark text-white text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          >
            {isAm ? 'ሁሉንም ተቀበል' : 'Accept'}
          </button>
        </div>
      </div>
    </aside>
  )
}
