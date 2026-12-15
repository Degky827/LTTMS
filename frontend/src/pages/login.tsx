import React, { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Button, Input } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { validateEmail, validatePassword } from '@/lib/validation/authValidation'
import { canAccessRoute, getPostLoginRedirect } from '@/lib/auth/route-access'
import { User, UserRole } from '@/types/user'

export default function LoginPage() {
  const { login, refreshSession, sessionExpired, clearSessionExpired } = useAuth()
  const { t } = useLanguage()
  const router = useRouter()
  const { redirect, expired } = router.query

  const [form, setForm] = useState({ email: '', password: '', rememberMe: false })
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  // 2FA state
  const [twoFactor, setTwoFactor] = useState<{ token: string } | null>(null)
  const [twoFactorCode, setTwoFactorCode] = useState('')

  const validateField = (field: 'email' | 'password', value: string) => {
    if (field === 'email') {
      const key = validateEmail(value)
      setErrors((prev) => ({ ...prev, email: key ? t(`auth.${key}`) : undefined }))
      return !key
    }
    const key = validatePassword(value, 1)
    setErrors((prev) => ({ ...prev, password: key ? t(`auth.${key}`) : undefined }))
    return !key
  }

  const validateAll = () => {
    const emailOk = validateField('email', form.email)
    const passwordOk = validateField('password', form.password)
    return emailOk && passwordOk
  }

  const handleRoleRedirect = (loggedInUser: User) => {
    clearSessionExpired()
    if (
      redirect &&
      typeof redirect === 'string' &&
      redirect.startsWith('/') &&
      !redirect.startsWith('//')
    ) {
      const targetPath = redirect.split('?')[0]
      const isCrossPortalRedirectForAdmin =
        loggedInUser.role === 'admin' &&
        (targetPath.startsWith('/vendor') || targetPath.startsWith('/tourist'))
      if (!isCrossPortalRedirectForAdmin && canAccessRoute(loggedInUser, targetPath).allowed) {
        router.push(redirect)
        return
      }
    }
    router.push(getPostLoginRedirect(loggedInUser.role as UserRole))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!validateAll()) return

    setLoading(true)
    try {
      const result = await login(form.email.trim().toLowerCase(), form.password, form.rememberMe)
      if (result.requiresTwoFactor) {
        setTwoFactor({ token: result.twoFactorToken || '' })
      } else if (result.user) {
        handleRoleRedirect(result.user)
      }
    } catch (err: any) {
      const isNetwork =
        err?.isNetworkError ||
        err?.code === 'ERR_NETWORK' ||
        (err?.status === 0 && !err?.response)

      if (isNetwork) {
        const targetUrl = apiClient.getBaseURL()
        setError(`${t('common.somethingWentWrong')} (${targetUrl})`)
        return
      }

      const data = err?.response?.data || err?.data
      const responseMessage = data?.message || err?.message
      
      // Handle email not verified error
      if (data?.code === 'EMAIL_NOT_VERIFIED' || data?.requiresVerification) {
        setError(
          responseMessage || 
          t('auth.emailNotVerified', 'Please verify your email address before logging in. Check your inbox for the verification link.')
        )
      } else {
        setError(responseMessage || t('auth.invalidCredentials', 'Invalid email or password. Please try again.'))
      }
    } finally {
      setLoading(false)
    }
  }

  const handleTwoFactorVerify = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const { apiClient } = await import('@/lib/api/client')
      const res = await apiClient.post<{ user: any }>(
        API_ENDPOINTS.AUTH.TWO_FACTOR_VERIFY,
        {
          twoFactorToken: twoFactor!.token,
          code: twoFactorCode,
        },
        { headers: { 'x-cookie-auth': 'true' } }
      )
      await refreshSession()
      handleRoleRedirect(res.user)
    } catch (err: any) {
      setError(err.response?.data?.message || t('auth.invalidCredentials'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.signIn', 'Sign In')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.welcomeBack', 'Welcome Back')}
        panelSubtitle={t(
          'auth.signInSubtitle',
          'Sign in to manage your bookings and eco-adventures'
        )}
      >
        {twoFactor ? (
          <form onSubmit={handleTwoFactorVerify} className="space-y-5" noValidate>
            <div>
              <h1 className="text-2xl font-bold text-text-primary font-heading">
                {t('auth.twoFactorTitle', 'Two-Factor Authentication')}
              </h1>
              <p className="text-xs text-text-secondary mt-1">
                {t('auth.twoFactorSubtitle', 'Enter the 6-digit code sent to your email or phone')}
              </p>
            </div>

            {(expired === '1' || sessionExpired) && !error && (
              <Alert variant="warning">
                {t(
                  'auth.sessionExpiredFriendly',
                  'Your session has expired. Please sign in again to continue.'
                )}
              </Alert>
            )}

            {error && <Alert variant="danger">{error}</Alert>}

            <Input
              label={t('auth.verifyCode', 'Verify Code')}
              value={twoFactorCode}
              onChange={(e) => setTwoFactorCode(e.target.value)}
              placeholder="123456"
              required
            />

            <Button type="submit" variant="primary" fullWidth isLoading={loading}>
              {loading ? t('auth.verifying', 'Verifying...') : t('auth.verifyCode', 'Verify Code')}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <h1 className="text-2xl font-bold text-text-primary font-heading">
                {t('auth.welcomeBack', 'Welcome Back')}
              </h1>
              <p className="text-xs text-text-secondary mt-1">
                {t('auth.signInSubtitle', 'Sign in to manage your bookings and eco-adventures')}
              </p>
            </div>

            {(expired === '1' || sessionExpired) && !error && (
              <Alert variant="warning">
                {t(
                  'auth.sessionExpiredFriendly',
                  'Your session has expired. Please sign in again to continue.'
                )}
              </Alert>
            )}

            {error && <Alert variant="danger">{error}</Alert>}

            <Input
              label={t('auth.email', 'Email Address')}
              type="email"
              name="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={(e) => {
                setForm({ ...form, email: e.target.value })
                if (errors.email) validateField('email', e.target.value)
              }}
              onBlur={(e) => validateField('email', e.target.value)}
              error={errors.email}
              placeholder="traveler@laketana.et"
            />

            <Input
              label={t('auth.password', 'Password')}
              type="password"
              name="password"
              autoComplete="current-password"
              required
              showPasswordToggle
              value={form.password}
              onChange={(e) => {
                setForm({ ...form, password: e.target.value })
                if (errors.password) validateField('password', e.target.value)
              }}
              onBlur={(e) => validateField('password', e.target.value)}
              error={errors.password}
              placeholder="••••••••"
            />

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={form.rememberMe}
                  onChange={(e) => setForm({ ...form, rememberMe: e.target.checked })}
                  className="w-4 h-4 rounded border-surface-border text-lake focus-visible:ring-2 focus-visible:ring-lake"
                />
                <span>{t('auth.rememberMe', 'Remember me')}</span>
              </label>

              <Link
                href="/forgot-password"
                className="inline-flex items-center min-h-[44px] text-xs font-semibold text-lake hover:underline rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.forgotPassword', 'Forgot password?')}
              </Link>
            </div>

            <Button type="submit" variant="primary" fullWidth isLoading={loading} disabled={loading}>
              {loading ? t('auth.signingIn', 'Signing in...') : t('auth.signIn', 'Sign In')}
            </Button>

            <div className="pt-4 border-t border-surface-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-text-secondary">
              <span>
                {t('auth.noAccount', "Don't have an account?")}{' '}
                <Link
                  href="/register"
                  className="font-semibold text-lake hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake rounded"
                >
                  {t('auth.createOne', 'Create one')}
                </Link>
              </span>
            </div>
          </form>
        )}
      </AuthSplitLayout>
    </PublicLayout>
  )
}
