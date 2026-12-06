import React, { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Button, Input } from '@/components/ui'
import { useLanguage } from '@/contexts/LanguageContext'
import { validateEmail } from '@/lib/validation/authValidation'

export default function ForgotPasswordPage() {
  const { t } = useLanguage()
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | undefined>()
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  const validate = (value: string) => {
    const key = validateEmail(value)
    setEmailError(key ? t(`auth.${key}`) : undefined)
    return !key
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate(email)) return

    setLoading(true)
    try {
      const { apiClient } = await import('@/lib/api/client')
      await apiClient.post('/auth/forgot-password', { email: email.trim().toLowerCase() })
    } catch {
      // Intentionally ignore backend response so account existence is never revealed
    } finally {
      setLoading(false)
      setSent(true)
    }
  }

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.forgotPassword', 'Forgot password?')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.forgotTitle', 'Reset your password')}
        panelSubtitle={t(
          'auth.forgotSubtitle',
          'Enter your email address and we will send reset instructions if an account matches.'
        )}
      >
        {sent ? (
          <div className="space-y-4 text-center py-4">
            <Alert variant="info" title={t('auth.forgotSentTitle', 'Check your email')}>
              {t(
                'auth.forgotSentDesc',
                'If an account exists for that email address, password reset instructions have been sent.'
              )}
            </Alert>
            <Link
              href="/login"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              {t('auth.backToLogin', 'Back to Login')}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <h1 className="text-2xl font-bold text-text-primary font-heading">
                {t('auth.forgotTitle', 'Reset your password')}
              </h1>
              <p className="text-xs text-text-secondary mt-1">
                {t(
                  'auth.forgotSubtitle',
                  'Enter your email address and we will send reset instructions if an account matches.'
                )}
              </p>
            </div>

            <Input
              label={t('auth.email', 'Email Address')}
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (emailError) validate(e.target.value)
              }}
              onBlur={(e) => validate(e.target.value)}
              error={emailError}
              placeholder="traveler@laketana.et"
            />

            <Button type="submit" variant="primary" fullWidth isLoading={loading} disabled={loading}>
              {loading ? t('common.loading', 'Loading...') : t('auth.sendResetLink', 'Send Reset Link')}
            </Button>

            <div className="pt-4 border-t border-surface-border text-center">
              <Link
                href="/login"
                className="inline-flex items-center min-h-[44px] text-xs font-semibold text-lake hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.backToLogin', 'Back to Login')}
              </Link>
            </div>
          </form>
        )}
      </AuthSplitLayout>
    </PublicLayout>
  )
}
