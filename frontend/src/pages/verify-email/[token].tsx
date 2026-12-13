import React, { useState, useEffect, useRef } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Spinner } from '@/components/ui'
import { useLanguage } from '@/contexts/LanguageContext'
import { API_ENDPOINTS } from '@/lib/api/endpoints'

export default function VerifyEmailPage() {
  const router = useRouter()
  const { token } = router.query
  const { t } = useLanguage()
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [unlinkedGuestCount, setUnlinkedGuestCount] = useState(0)
  const attemptedTokenRef = useRef<string | null>(null)

  useEffect(() => {
    if (!router.isReady || !token) return
    const rawToken = Array.isArray(token) ? token[0] : token
    if (!rawToken || attemptedTokenRef.current === rawToken) return
    attemptedTokenRef.current = rawToken

    const verify = async () => {
      try {
        const { apiClient } = await import('@/lib/api/client')
        const res = await apiClient.get<{ message?: string; unlinkedGuestBookingsCount?: number }>(
          API_ENDPOINTS.AUTH.VERIFY_EMAIL(encodeURIComponent(rawToken))
        )
        setStatus('success')
        setMessage(res.message || '')
        setUnlinkedGuestCount(Number(res.unlinkedGuestBookingsCount || 0))
      } catch (err: any) {
        setStatus('error')
        setMessage(
          err?.data?.message ||
            err?.response?.data?.message ||
            err?.message ||
            t('auth.verifyFailedDesc')
        )
      }
    }
    verify()
  }, [router.isReady, token, t])

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.verifyTitle', 'Email Verification')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.verifyTitle', 'Email Verification')}
        panelSubtitle={t(
          'auth.signInSubtitle',
          'Sign in to manage your bookings and eco-adventures'
        )}
      >
        <div className="py-6 text-center space-y-5">
          <h1 className="text-2xl font-bold text-text-primary font-heading">
            {t('auth.verifyTitle', 'Email Verification')}
          </h1>

          {status === 'loading' && (
            <div className="flex flex-col items-center gap-3 py-4">
              <Spinner size="lg" variant="primary" />
              <p className="text-sm text-text-secondary">
                {t('auth.verifyingEmail', 'Verifying your email...')}
              </p>
            </div>
          )}

          {status === 'success' && (
            <div className="space-y-4">
              <Alert variant="success" title={t('auth.verifySuccessTitle', 'Email Verified!')}>
                {message || t('auth.accountCreatedDesc')}
              </Alert>
              {unlinkedGuestCount > 0 && (
                <Alert variant="info">
                  We found {unlinkedGuestCount} earlier guest booking(s) matching your verified
                  email. Sign in to confirm linking them to your account.
                </Alert>
              )}
              <Link
                href="/login"
                className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.signIn', 'Sign In')}
              </Link>
            </div>
          )}

          {status === 'error' && (
            <div className="space-y-4">
              <Alert variant="danger" title={t('auth.verifyFailedTitle', 'Verification Failed')}>
                {message || t('auth.verifyFailedDesc')}
              </Alert>
              <Link
                href="/login"
                className="inline-flex items-center justify-center min-h-[44px] px-5 text-sm font-semibold text-lake hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.backToLogin', 'Back to Login')}
              </Link>
            </div>
          )}
        </div>
      </AuthSplitLayout>
    </PublicLayout>
  )
}
