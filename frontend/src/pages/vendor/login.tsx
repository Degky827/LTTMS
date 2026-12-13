import React, { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Button, Input } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { useToast } from '@/contexts/ToastContext'
import { validateEmail, validatePassword } from '@/lib/validation/authValidation'
import { getPostLoginRedirect } from '@/lib/auth/route-access'
import { UserRole } from '@/types/user'

export default function VendorLoginPage() {
  const router = useRouter()
  const { login } = useAuth()
  const { t } = useLanguage()
  const { toast } = useToast()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    const okEmail = validateField('email', email)
    const okPass = validateField('password', password)
    if (!okEmail || !okPass) return

    setLoading(true)
    try {
      const res = await login(email.trim().toLowerCase(), password, rememberMe)
      if (res.requiresTwoFactor) {
        router.push(`/login?twoFactor=true&token=${res.twoFactorToken}`)
        return
      }

      toast.success(t('auth.signIn', 'Sign In'))
      const target = res.user?.role ? getPostLoginRedirect(res.user.role as UserRole) : '/vendor/dashboard'
      router.push(target)
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        err.message ||
        t('auth.invalidCredentials', 'Invalid email or password. Please try again.')
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.vendorPortalTitle', 'Vendor Business Portal')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.vendorPortalTitle', 'Vendor Business Portal')}
        panelSubtitle={t(
          'auth.vendorPortalSubtitle',
          'Sign in to manage your Lake Tana tours, bookings, and earnings.'
        )}
      >
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div>
            <h1 className="text-2xl font-bold text-text-primary font-heading">
              {t('auth.vendorPortalTitle', 'Vendor Business Portal')}
            </h1>
            <p className="text-xs text-text-secondary mt-1">
              {t(
                'auth.vendorPortalSubtitle',
                'Sign in to manage your Lake Tana tours, bookings, and earnings.'
              )}
            </p>
          </div>

          {error && <Alert variant="danger">{error}</Alert>}

          <Input
            label={t('auth.email', 'Email Address')}
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (errors.email) validateField('email', e.target.value)
            }}
            onBlur={(e) => validateField('email', e.target.value)}
            error={errors.email}
            placeholder="vendor@laketana.et"
          />

          <Input
            label={t('auth.password', 'Password')}
            type="password"
            name="password"
            autoComplete="current-password"
            required
            showPasswordToggle
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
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
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-surface-border text-lake focus-visible:ring-2 focus-visible:ring-lake"
              />
              <span>{t('auth.rememberMe', 'Remember me')}</span>
            </label>

            <Link
              href="/forgot-password"
              className="inline-flex items-center min-h-[44px] text-xs font-semibold text-lake hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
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
              <Link href="/vendor/register" className="font-semibold text-eco hover:underline">
                {t('footer.becomeVendor', 'Become a Vendor')}
              </Link>
            </span>

            <span>
              {t('auth.areYouTourist', 'Are you a traveler?')}{' '}
              <Link href="/login" className="font-semibold text-lake hover:underline">
                {t('auth.touristLoginLink', 'Traveler Login')}
              </Link>
            </span>
          </div>
        </form>
      </AuthSplitLayout>
    </PublicLayout>
  )
}
