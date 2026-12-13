import React, { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Button, Input } from '@/components/ui'
import { useLanguage } from '@/contexts/LanguageContext'
import { validatePassword } from '@/lib/validation/authValidation'

export default function ResetPasswordPage() {
  const router = useRouter()
  const { token } = router.query
  const { t } = useLanguage()

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  const validateField = (field: 'password' | 'confirm', value: string) => {
    if (field === 'password') {
      const key = validatePassword(value, 8)
      setErrors((prev) => ({
        ...prev,
        password: key
          ? key === 'passwordCommon'
            ? t('auth.passwordCommon', 'Please choose a less common password.')
            : t(`auth.${key}`)
          : undefined,
      }))
      return !key
    }
    const mismatch = value !== password ? t('auth.passwordsMismatch') : undefined
    setErrors((prev) => ({ ...prev, confirm: mismatch }))
    return !mismatch
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const okPass = validateField('password', password)
    const okConfirm = validateField('confirm', confirm)
    if (!okPass || !okConfirm) return

    setLoading(true)
    try {
      const { apiClient } = await import('@/lib/api/client')
      await apiClient.put(`/auth/reset-password/${token}`, { password })
      setSuccess(true)
    } catch (err: any) {
      setError(err.response?.data?.message || t('auth.verifyFailedDesc'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.resetTitle', 'Choose a new password')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.resetTitle', 'Choose a new password')}
        panelSubtitle={t(
          'auth.resetSubtitle',
          'Enter a strong password for your Lake Tana account.'
        )}
      >
        {success ? (
          <div className="space-y-4 text-center py-4">
            <Alert variant="success" title={t('auth.resetSuccessTitle', 'Password updated!')}>
              {t(
                'auth.resetSuccessDesc',
                'Your password has been reset successfully. You can now sign in.'
              )}
            </Alert>
            <Link
              href="/login"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              {t('auth.signIn', 'Sign In')}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <h1 className="text-2xl font-bold text-text-primary font-heading">
                {t('auth.resetTitle', 'Choose a new password')}
              </h1>
              <p className="text-xs text-text-secondary mt-1">
                {t('auth.resetSubtitle', 'Enter a strong password for your Lake Tana account.')}
              </p>
            </div>

            {error && <Alert variant="danger">{error}</Alert>}

            <Input
              label={t('auth.newPassword', 'New Password')}
              type="password"
              name="password"
              autoComplete="new-password"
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

            <Input
              label={t('auth.confirmNewPassword', 'Confirm New Password')}
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              required
              showPasswordToggle
              value={confirm}
              onChange={(e) => {
                setConfirm(e.target.value)
                if (errors.confirm) validateField('confirm', e.target.value)
              }}
              onBlur={(e) => validateField('confirm', e.target.value)}
              error={errors.confirm}
              placeholder="••••••••"
            />

            <Button type="submit" variant="primary" fullWidth isLoading={loading} disabled={loading}>
              {loading
                ? t('auth.resetting', 'Resetting...')
                : t('auth.resetPasswordBtn', 'Reset Password')}
            </Button>
          </form>
        )}
      </AuthSplitLayout>
    </PublicLayout>
  )
}
