import React, { useState, useEffect } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Button, Input, Select } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { apiClient } from '@/lib/api/client'
import {
  getPasswordStrength,
  validateEmail,
  validateOptionalPhone,
  validatePassword,
} from '@/lib/validation/authValidation'

export default function RegisterPage() {
  const { register } = useAuth()
  const { t, language } = useLanguage()
  const router = useRouter()
  const { role: queryRole } = router.query

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    preferredLanguage: (language === 'am' ? 'am' : 'en') as 'en' | 'am',
    customerType: 'individual' as 'individual' | 'business',
    businessName: '',
    tradeLicenceNumber: '',
    password: '',
    agreedToTerms: false,
  })
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [resendMessage, setResendMessage] = useState('')

  useEffect(() => {
    if (queryRole === 'vendor') {
      router.replace('/vendor/register')
    }
  }, [queryRole, router])

  const validateField = (field: string, value: string | boolean) => {
    let message: string | undefined
    if (field === 'name') {
      if (!String(value).trim()) message = t('auth.nameRequired')
    } else if (field === 'email') {
      const key = validateEmail(String(value))
      if (key) message = t(`auth.${key}`)
    } else if (field === 'phone') {
      const key = validateOptionalPhone(String(value))
      if (key) message = t(`auth.${key}`)
    } else if (field === 'password') {
      const key = validatePassword(String(value), 8)
      if (key) {
        message =
          key === 'passwordCommon'
            ? t('auth.passwordCommon', 'Please choose a less common password.')
            : t(`auth.${key}`)
      }
    } else if (field === 'agreedToTerms') {
      if (!value) message = t('auth.termsRequired')
    } else if (field === 'businessName' && form.customerType === 'business') {
      if (!String(value).trim()) message = t('auth.businessNameRequired', 'Business name is required for business buyers')
    } else if (field === 'tradeLicenceNumber' && form.customerType === 'business') {
      if (!String(value).trim()) message = t('auth.tradeLicenceRequired', 'Trade licence number is required for business buyers')
    }
    setErrors((prev) => ({ ...prev, [field]: message }))
    return !message
  }

  const validateAll = () => {
    const okName = validateField('name', form.name)
    const okEmail = validateField('email', form.email)
    const okPhone = validateField('phone', form.phone)
    const okPass = validateField('password', form.password)
    const okTerms = validateField('agreedToTerms', form.agreedToTerms)
    const okBizName = form.customerType === 'business' ? validateField('businessName', form.businessName) : true
    const okTrade = form.customerType === 'business' ? validateField('tradeLicenceNumber', form.tradeLicenceNumber) : true
    return okName && okEmail && okPhone && okPass && okTerms && okBizName && okTrade
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!validateAll()) return

    setLoading(true)
    try {
      const normalizedEmail = form.email.trim().toLowerCase()
      const payload: any = {
        name: form.name.trim(),
        email: normalizedEmail,
        password: form.password,
        preferredLanguage: form.preferredLanguage,
        consentAccepted: true,
        consentNoticeVersion: '2026-12-v1',
        role: 'tourist',
        customerType: form.customerType,
        ...(form.customerType === 'business'
          ? {
              businessName: form.businessName.trim(),
              tradeLicenceNumber: form.tradeLicenceNumber.trim(),
            }
          : {}),
      }
      if (form.phone.trim()) {
        payload.phone = form.phone.trim()
      }

      await register(payload)
      setRegisteredEmail(normalizedEmail)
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
      setError(data?.message || err?.message || t('common.somethingWentWrong'))
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    if (!registeredEmail) return
    setResending(true)
    setResendMessage('')
    try {
      const { apiClient } = await import('@/lib/api/client')
      await apiClient.post('/auth/resend-verification', { email: registeredEmail })
      setResendMessage(t('auth.resendSuccess', 'Verification email resent!'))
    } catch {
      setResendMessage(t('auth.resendSuccess', 'Verification email resent!'))
    } finally {
      setResending(false)
    }
  }

  const strength = getPasswordStrength(form.password)
  const strengthColor =
    strength.level === 1
      ? 'bg-danger'
      : strength.level === 2
        ? 'bg-warning'
        : 'bg-eco'

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.createAccount', 'Create Your Account')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.createAccount', 'Create Your Account')}
        panelSubtitle={t(
          'auth.createAccountSubtitle',
          'Start your eco-adventure journey today'
        )}
      >
        {registeredEmail ? (
          <div className="text-center py-6 space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-eco-light text-eco flex items-center justify-center">
              <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold text-text-primary font-heading">
              {t('auth.checkEmailTitle', 'Check your email')}
            </h1>
            <p className="text-sm text-text-secondary max-w-md mx-auto">
              {t(
                'auth.checkEmailDesc',
                'We sent a verification link to your email address. Please open it to activate your account.'
              )}{' '}
              <span className="font-semibold text-text-primary">{registeredEmail}</span>
            </p>
            {resendMessage && <Alert variant="success">{resendMessage}</Alert>}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <Button variant="outline" onClick={handleResend} isLoading={resending}>
                {resending
                  ? t('auth.resendingEmail', 'Sending...')
                  : t('auth.resendEmail', 'Resend verification email')}
              </Button>
              <Link
                href="/login"
                className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.signIn', 'Sign In')}
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <h1 className="text-2xl font-bold text-text-primary font-heading">
                {t('auth.createAccount', 'Create Your Account')} ({t('auth.tourist', 'Tourist / Customer')})
              </h1>
              <p className="text-xs text-text-secondary mt-1">
                {t('auth.createAccountSubtitle', 'Start your eco-adventure journey today')}
              </p>
            </div>

            <Select
              label={t('auth.customerType', 'Customer Type')}
              name="customerType"
              value={form.customerType}
              onChange={(e) =>
                setForm({
                  ...form,
                  customerType: e.target.value === 'business' ? 'business' : 'individual',
                })
              }
              options={[
                { value: 'individual', label: t('auth.customerTypeIndividual', 'Individual Traveler / Buyer') },
                { value: 'business', label: t('auth.customerTypeBusiness', 'Business Buyer (Hotel, Restaurant, Company)') },
              ]}
            />

            {form.customerType === 'business' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('auth.businessName', 'Business Name')}
                  name="businessName"
                  required
                  value={form.businessName}
                  onChange={(e) => {
                    setForm({ ...form, businessName: e.target.value })
                    if (errors.businessName) validateField('businessName', e.target.value)
                  }}
                  error={errors.businessName}
                  placeholder="Blue Nile Hotel"
                />
                <Input
                  label={t('auth.tradeLicenceNumber', 'Trade Licence Number')}
                  name="tradeLicenceNumber"
                  required
                  value={form.tradeLicenceNumber}
                  onChange={(e) => {
                    setForm({ ...form, tradeLicenceNumber: e.target.value })
                    if (errors.tradeLicenceNumber) validateField('tradeLicenceNumber', e.target.value)
                  }}
                  error={errors.tradeLicenceNumber}
                  placeholder="TL-BD-12345"
                />
              </div>
            )}

            {error && <Alert variant="danger">{error}</Alert>}

            <Input
              label={t('auth.fullName', 'Full Name')}
              name="name"
              autoComplete="name"
              required
              value={form.name}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value })
                if (errors.name) validateField('name', e.target.value)
              }}
              onBlur={(e) => validateField('name', e.target.value)}
              error={errors.name}
              placeholder="Abebe Bikila"
            />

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

            <div>
              <Input
                label={t('auth.phoneOptional', 'Phone Number (optional)')}
                type="tel"
                name="phone"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => {
                  setForm({ ...form, phone: e.target.value })
                  if (errors.phone) validateField('phone', e.target.value)
                }}
                onBlur={(e) => validateField('phone', e.target.value)}
                error={errors.phone}
                placeholder="+251 9XX XXX XXX"
              />
              <p className="text-[11px] text-text-muted mt-1">
                {t('auth.whyAskPhone', 'Why we ask: Used only for booking updates if you choose to share it.')}
              </p>
            </div>

            <Select
              label={t('auth.preferredLanguage', 'Preferred Language')}
              name="preferredLanguage"
              value={form.preferredLanguage}
              onChange={(e) =>
                setForm({
                  ...form,
                  preferredLanguage: e.target.value === 'am' ? 'am' : 'en',
                })
              }
              options={[
                { value: 'en', label: 'English' },
                { value: 'am', label: 'አማርኛ (Amharic)' },
              ]}
            />

            <div className="space-y-1.5">
              <Input
                label={t('auth.password', 'Password')}
                type="password"
                name="password"
                autoComplete="new-password"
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
              {form.password.length > 0 && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full bg-surface-border rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${strengthColor}`}
                      style={{ width: strength.width }}
                    />
                  </div>
                  <p className="text-[11px] text-text-secondary">
                    {t(`auth.${strength.key}`)}
                  </p>
                </div>
              )}
            </div>

            <div>
              <label className="inline-flex items-start gap-2.5 min-h-[44px] py-2 cursor-pointer text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={form.agreedToTerms}
                  onChange={(e) => {
                    setForm({ ...form, agreedToTerms: e.target.checked })
                    validateField('agreedToTerms', e.target.checked)
                  }}
                  aria-invalid={errors.agreedToTerms ? true : undefined}
                  className="mt-0.5 w-4 h-4 rounded border-surface-border text-lake focus-visible:ring-2 focus-visible:ring-lake"
                />
                <span>{t('auth.agreeTerms')}</span>
              </label>
              {errors.agreedToTerms && (
                <p className="text-xs text-danger font-medium">{errors.agreedToTerms}</p>
              )}
            </div>

            <Button type="submit" variant="primary" fullWidth isLoading={loading} disabled={loading}>
              {loading
                ? t('auth.creatingAccount', 'Creating Account...')
                : t('auth.createAccount', 'Create Your Account')}
            </Button>

            <div className="pt-4 border-t border-surface-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-text-secondary">
              <span>
                {t('auth.haveAccount', 'Already have an account?')}{' '}
                <Link href="/login" className="font-semibold text-lake hover:underline">
                  {t('auth.signIn', 'Sign In')}
                </Link>
              </span>
              <span>
                {t('auth.areYouVendor', 'Are you a vendor?')}{' '}
                <Link href="/vendor/register" className="font-semibold text-eco hover:underline">
                  {t('footer.becomeVendor', 'Become a Vendor')}
                </Link>
              </span>
            </div>
          </form>
        )}
      </AuthSplitLayout>
    </PublicLayout>
  )
}
