import React, { useEffect, useState } from 'react'
import { useLanguage } from '@/contexts/LanguageContext'

const LAST_UPDATED_KEY = 'lttms_last_online_hhmm'

function formatHHMM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export const OfflineBanner: React.FC = () => {
  const { language } = useLanguage()
  const isAm = language === 'am'

  const [isOffline, setIsOffline] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<string>('--:--')

  useEffect(() => {
    if (typeof window === 'undefined') return

    // Register service worker only in production; in development unregister stale SWs to prevent Fast Refresh reload loops
    if ('serviceWorker' in navigator) {
      if (process.env.NODE_ENV === 'production') {
        navigator.serviceWorker.register('/sw.js').catch(() => {})
      } else {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => regs.forEach((r) => r.unregister().catch(() => {})))
          .catch(() => {})
      }
    }

    const syncStatus = () => {
      const online = navigator.onLine
      setIsOffline(!online)
      if (online) {
        const nowStr = formatHHMM(new Date())
        setLastUpdated(nowStr)
        try {
          localStorage.setItem(LAST_UPDATED_KEY, nowStr)
        } catch {
          // ignore storage errors
        }
      } else {
        try {
          const saved = localStorage.getItem(LAST_UPDATED_KEY)
          if (saved) setLastUpdated(saved)
        } catch {
          // ignore
        }
      }
    }

    syncStatus()
    window.addEventListener('online', syncStatus)
    window.addEventListener('offline', syncStatus)
    return () => {
      window.removeEventListener('online', syncStatus)
      window.removeEventListener('offline', syncStatus)
    }
  }, [])

  if (!isOffline) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-[60] w-full bg-amber-950 text-amber-100 border-b border-amber-700 px-4 py-2.5 text-center text-xs sm:text-sm font-semibold"
    >
      {isAm
        ? `ከመስመር ውጭ ነዎት። የተቀመጠ ይዘት እየታየ ነው። መጨረሻ የዘመነው፦ ${lastUpdated}`
        : `You're offline. Showing saved content. Last updated: ${lastUpdated}`}
    </div>
  )
}
