import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { notificationService } from '@/features/notifications/services/notificationService'
import { getSocket, offSocketEvent } from '@/lib/socket'
import { useToast } from '@/contexts/ToastContext'
import { Logo } from '@/components/shared/Logo'
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { Dropdown } from '@/components/ui/Dropdown'
import { cn } from '@/lib/utils/cn'

export interface TouristLayoutProps {
  children: React.ReactNode
  title?: string
}

export const TouristLayout: React.FC<TouristLayoutProps> = ({ children, title }) => {
  const router = useRouter()
  const { user, logout } = useAuth()
  const { language } = useLanguage()
  const isAm = language === 'am'
  const { toast } = useToast()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    if (!user) return
    let mounted = true
    notificationService
      .getUnreadCount()
      .then((res) => {
        const count =
          typeof res?.count === 'number'
            ? res.count
            : typeof (res as any)?.unreadCount === 'number'
            ? (res as any).unreadCount
            : typeof (res as any)?.data?.unreadCount === 'number'
            ? (res as any).data.unreadCount
            : 0
        if (mounted) {
          setUnreadCount(count)
        }
      })
      .catch(() => {})

    const socket = getSocket()
    const handleNotification = (payload: any) => {
      if (!mounted) return
      setUnreadCount((c) => c + 1)
      if (payload?.title) {
        toast.info(`${payload.title}: ${payload.message || ''}`.trim())
      }
    }
    const handleAnnouncement = (announcement: any) => {
      if (!mounted) return
      const target = String(announcement?.target || 'all').toLowerCase()
      if (target === 'all' || target === 'tourist' || target === 'tourists') {
        if (announcement?.title) {
          toast.info(`📢 ${announcement.title}: ${announcement.message || ''}`.trim())
        }
      }
    }
    if (socket) {
      socket.on('notification:new', handleNotification)
      socket.on('announcement', handleAnnouncement)
    }

    return () => {
      mounted = false
      offSocketEvent('notification:new', handleNotification)
      offSocketEvent('announcement', handleAnnouncement)
    }
  }, [user, router.pathname])

  const touristNavItems = [
    {
      label: isAm ? 'ዳሽቦርድ' : 'Dashboard',
      href: '/tourist',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የገበያ ቦታን ያስሱ' : 'Explore Marketplace',
      href: '/tourist/marketplace',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የጀልባ እና መሣሪያ ኪራይ' : 'Boat & Gear Rentals',
      href: '/rentals',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የዓሣ ገበያ' : 'Fish Market',
      href: '/fish',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የእኔ የዓሣ ትዕዛዞች' : 'My Fish Orders',
      href: '/fish/orders',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      ),
    },
    {
      label: isAm ? 'መዳረሻዎች' : 'Destinations',
      href: '/tourist/destinations',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የእኔ ቦታ ማስያዣዎች' : 'My Bookings',
      href: '/tourist/bookings',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'ክፍያዎች እና ደረሰኞች' : 'Payments & Receipts',
      href: '/tourist/payments',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የተቀመጡ ተሞክሮዎች' : 'Saved Experiences',
      href: '/tourist/saved',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የእኔ ግምገማዎች' : 'My Reviews',
      href: '/tourist/reviews',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'ማሳወቂያዎች' : 'Notifications',
      href: '/tourist/notifications',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የደንበኞች ድጋፍ' : 'Customer Support',
      href: '/tourist/support',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z" />
        </svg>
      ),
    },
    {
      label: isAm ? 'የመገለጫ ቅንብሮች' : 'Profile Settings',
      href: '/tourist/profile',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
    },
  ]

  const userMenuItems = [
    {
      id: 'profile',
      label: isAm ? 'የመገለጫ ቅንብሮች' : 'Profile Settings',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
      onClick: () => router.push('/tourist/profile'),
    },
    {
      id: 'logout',
      label: isAm ? 'ውጣ' : 'Sign Out',
      danger: true,
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
        </svg>
      ),
      onClick: () => logout(),
    },
  ]

  return (
    <div className="min-h-screen flex bg-surface-muted">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-surface-border flex flex-col transition-transform duration-200 lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="p-5 border-b border-surface-border flex items-center justify-between">
          <Logo variant="compact" />
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="lg:hidden p-1 rounded-md text-text-secondary hover:bg-gray-100"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-4 py-3">
          <div className="p-3 rounded-xl bg-primary-50/70 border border-primary-100 flex items-center gap-3">
            <Avatar name={user?.name || 'Tourist'} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-text-primary truncate">{user?.name || (isAm ? 'እንግዳ ቱሪስት' : 'Guest Tourist')}</p>
              <Badge variant="primary" size="sm">{isAm ? 'የቱሪስት ፖርታል' : 'Tourist Portal'}</Badge>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-2 space-y-1">
          {touristNavItems.map((item) => {
            const isActive =
              item.href === '/tourist'
                ? router.pathname === '/tourist' || router.pathname === '/tourist/dashboard'
                : router.pathname === item.href || router.pathname.startsWith(`${item.href}/`)
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold transition-colors',
                  isActive
                    ? 'bg-primary-500 text-white shadow-lake-sm'
                    : 'text-text-secondary hover:text-text-primary hover:bg-gray-100'
                )}
              >
                <span>{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {item.href === '/tourist/notifications' && unreadCount > 0 && (
                  <span
                    className={cn(
                      'px-1.5 py-0.5 text-[10px] font-bold rounded-full leading-none',
                      isActive ? 'bg-white text-primary-700' : 'bg-primary-600 text-white'
                    )}
                  >
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        <div className="p-4 border-t border-surface-border space-y-2">
          {(user?.role === 'admin') && (
            <Link
              href="/admin/dashboard"
              className="flex items-center justify-center gap-2 w-full py-2 px-3 rounded-lg bg-lake-deep text-white text-xs font-semibold hover:bg-lake-teal transition-colors"
            >
              <span>{isAm ? 'ወደ አስተዳዳሪ ፖርታል ተመለስ' : 'Return to Admin Portal'}</span>
            </Link>
          )}
          <Link
            href="/"
            className="flex items-center gap-2 text-xs font-semibold text-text-secondary hover:text-primary-600 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            {isAm ? 'ወደ ህዝብ ገበያ ቦታ ተመለስ' : 'Back to Public Marketplace'}
          </Link>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-surface-border px-4 sm:px-8 flex items-center justify-between shadow-lake-sm">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar menu"
              className="lg:hidden p-2 rounded-lg text-text-secondary hover:bg-gray-100"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <h2 className="text-sm sm:text-base font-bold text-text-primary font-heading">
              {title || 'Tourist Dashboard'}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <LanguageSwitcher />

            <Dropdown
              trigger={
                <button
                  type="button"
                  className="flex items-center gap-2 p-1 rounded-full hover:ring-2 hover:ring-primary-500/20 transition-all"
                >
                  <Avatar name={user?.name || 'Tourist'} size="sm" status="online" />
                </button>
              }
              items={userMenuItems}
            />
          </div>
        </header>

        {/* Page Content Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  )
}

export default TouristLayout
