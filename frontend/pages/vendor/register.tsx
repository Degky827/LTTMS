import React, { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Badge, Button, Card, CardContent, Input, Select } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { useToast } from '@/contexts/ToastContext'
import {
  validateEmail,
  validateOptionalPhone,
  validatePassword,
} from '@/lib/validation/authValidation'

type Step = 1 | 2 | 3 | 4

export default function VendorRegisterPage() {
  const { register } = useAuth()
  const { t } = useLanguage()
  const { toast } = useToast()

  const [step, setStep] = useState<Step>(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    businessName: '',
    businessType: 'boat_operator',
    location: 'Bahir Dar Harbor / Lake Shore',
    kycLicenseName: '',
    kycSafetyName: '',
    agreedToTerms: false,
  })

  const steps: { id: Step; label: string }[] = [
    { id: 1, label: t('auth.stepAccount', 'Account') },
    { id: 2, label: t('auth.stepBusiness', 'Business info') },
    { id: 3, label: t('auth.stepKyc', 'KYC documents') },
    { id: 4, label: t('auth.stepReview', 'Review & submit') },
  ]

  const validateStep1 = () => {
    const nextErrors: Record<string, string | undefined> = {}
    if (!formData.name.trim()) nextErrors.name = t('auth.nameRequired')
    const emailKey = validateEmail(formData.email)
    if (emailKey) nextErrors.email = t(`auth.${emailKey}`)
    if (!formData.phone.trim()) {
      nextErrors.phone = t('auth.phoneInvalid')
    } else {
      const phoneKey = validateOptionalPhone(formData.phone)
      if (phoneKey) nextErrors.phone = t(`auth.${phoneKey}`)
    }
    const passKey = validatePassword(formData.password, 8)
    if (passKey) nextErrors.password = t(`auth.${passKey}`)
    if (formData.password !== formData.confirmPassword) {
      nextErrors.confirmPassword = t('auth.passwordsMismatch')
    }
    setErrors((prev) => ({ ...prev, ...nextErrors }))
    return Object.values(nextErrors).every((v) => !v)
  }

  const validateStep2 = () => {
    const nextErrors: Record<string, string | undefined> = {}
    if (!formData.businessName.trim()) {
      nextErrors.businessName = t('auth.businessNameRequired')
    }
    setErrors((prev) => ({ ...prev, ...nextErrors }))
    return Object.values(nextErrors).every((v) => !v)
  }

  const handleNext = () => {
    setError('')
    if (step === 1 && !validateStep1()) return
    if (step === 2 && !validateStep2()) return
    if (step < 4) setStep((prev) => (prev + 1) as Step)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!formData.agreedToTerms) {
      setErrors((prev) => ({ ...prev, agreedToTerms: t('auth.termsRequired') }))
      return
    }

    setLoading(true)
    try {
      await register({
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        phone: formData.phone.trim(),
        role: 'vendor',
        businessName: formData.businessName.trim(),
        businessType: formData.businessType,
        location: formData.location,
      })

      toast.success(t('auth.pendingVerificationTitle', 'Pending verification'))
      setSubmitted(true)
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || t('common.somethingWentWrong')
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.vendorRegisterTitle', 'Register Tourism Enterprise')} — LTTMS</title>
      </Head>

      <AuthSplitLayout
        panelTitle={t('auth.vendorRegisterTitle', 'Register Tourism Enterprise')}
        panelSubtitle={t(
          'auth.vendorRegisterSubtitle',
          "Join Lake Tana's official eco-tourism marketplace."
        )}
      >
        {submitted ? (
          <div className="py-6 text-center space-y-4">
            <Badge variant="warning" dot>
              {t('auth.pendingVerificationTitle', 'Pending verification')}
            </Badge>
            <h1 className="text-2xl font-bold text-text-primary font-heading">
              {t('auth.pendingVerificationTitle', 'Pending verification')}
            </h1>
            <p className="text-sm text-text-secondary max-w-md mx-auto">
              {t(
                'auth.pendingVerificationDesc',
                'Your vendor application has been submitted and is pending KYC verification by our team.'
              )}
            </p>
            <div className="pt-2">
              <Link
                href="/vendor/onboarding"
                className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.goToOnboarding', 'Continue to Vendor Onboarding')}
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-text-primary font-heading">
                {t('auth.vendorRegisterTitle', 'Register Tourism Enterprise')}
              </h1>
              <p className="text-xs text-text-secondary mt-1">
                {t('auth.vendorRegisterSubtitle', "Join Lake Tana's official eco-tourism marketplace.")}
              </p>
            </div>

            {/* 4-Step Progress Indicator */}
            <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label={t('auth.vendorRegisterTitle')}>
              {steps.map((s) => {
                const isActive = s.id === step
                const isDone = s.id < step
                return (
                  <li
                    key={s.id}
                    aria-current={isActive ? 'step' : undefined}
                    className={`p-2 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
                      isActive
                        ? 'border-lake bg-lake-light text-lake-dark'
                        : isDone
                          ? 'border-eco/30 bg-eco-light text-eco'
                          : 'border-surface-border bg-surface text-text-muted'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full text-[11px] flex items-center justify-center shrink-0 ${
                        isActive
                          ? 'bg-lake text-white'
                          : isDone
                            ? 'bg-eco text-white'
                            : 'bg-surface-border text-text-secondary'
                      }`}
                    >
                      {s.id}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </li>
                )
              })}
            </ol>

            {error && <Alert variant="danger">{error}</Alert>}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {step === 1 && (
                <>
                  <Input
                    label={t('auth.fullName', 'Full Name')}
                    name="name"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    onBlur={() => {
                      if (!formData.name.trim()) {
                        setErrors((prev) => ({ ...prev, name: t('auth.nameRequired') }))
                      } else {
                        setErrors((prev) => ({ ...prev, name: undefined }))
                      }
                    }}
                    error={errors.name}
                    placeholder="Abebe Kebede"
                  />
                  <Input
                    label={t('auth.email', 'Email Address')}
                    type="email"
                    name="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    onBlur={() => {
                      const key = validateEmail(formData.email)
                      setErrors((prev) => ({ ...prev, email: key ? t(`auth.${key}`) : undefined }))
                    }}
                    error={errors.email}
                    placeholder="vendor@laketana.et"
                  />
                  <Input
                    label={t('auth.phone', 'Phone Number')}
                    type="tel"
                    name="phone"
                    required
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    error={errors.phone}
                    placeholder="+251 9XX XXX XXX"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label={t('auth.password', 'Password')}
                      type="password"
                      name="password"
                      required
                      showPasswordToggle
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      onBlur={() => {
                        const key = validatePassword(formData.password, 8)
                        setErrors((prev) => ({
                          ...prev,
                          password: key ? t(`auth.${key}`) : undefined,
                        }))
                      }}
                      error={errors.password}
                      placeholder="••••••••"
                    />
                    <Input
                      label={t('auth.confirmPassword', 'Confirm Password')}
                      type="password"
                      name="confirmPassword"
                      required
                      showPasswordToggle
                      value={formData.confirmPassword}
                      onChange={(e) =>
                        setFormData({ ...formData, confirmPassword: e.target.value })
                      }
                      onBlur={() => {
                        setErrors((prev) => ({
                          ...prev,
                          confirmPassword:
                            formData.password !== formData.confirmPassword
                              ? t('auth.passwordsMismatch')
                              : undefined,
                        }))
                      }}
                      error={errors.confirmPassword}
                      placeholder="••••••••"
                    />
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <Input
                    label={t('auth.businessName', 'Business Name')}
                    name="businessName"
                    required
                    value={formData.businessName}
                    onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                    error={errors.businessName}
                    placeholder="Tana Eco Boats Cooperative"
                  />
                  <Select
                    label={t('auth.businessCategory', 'Business Category')}
                    name="businessType"
                    value={formData.businessType}
                    onChange={(e) => setFormData({ ...formData, businessType: e.target.value })}
                    options={[
                      { value: 'boat_operator', label: t('auth.boatOperator', 'Boat Operator') },
                      { value: 'tour_guide', label: t('auth.tourGuide', 'Tour Guide') },
                      { value: 'eco_lodge', label: t('auth.ecoLodge', 'Eco-Lodge / Hotel') },
                      { value: 'cultural_dining', label: t('auth.culturalDining', 'Cultural & Dining') },
                    ]}
                  />
                  <Input
                    label={t('auth.operatingLocation', 'Operating Location')}
                    name="location"
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                  />
                </>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="kyc-license"
                      className="block text-xs font-semibold uppercase tracking-wider text-text-primary mb-1.5"
                    >
                      {t('auth.kycLicenseLabel', 'Trade / Tourism License (PDF or Image)')}
                    </label>
                    <input
                      id="kyc-license"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          kycLicenseName: e.target.files?.[0]?.name || '',
                        })
                      }
                      className="block w-full text-xs text-text-secondary file:mr-3 file:min-h-[44px] file:px-4 file:rounded-lg file:border-0 file:bg-lake-light file:text-lake-dark file:font-semibold hover:file:bg-lake/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="kyc-safety"
                      className="block text-xs font-semibold uppercase tracking-wider text-text-primary mb-1.5"
                    >
                      {t('auth.kycSafetyLabel', 'Boat / Safety Permit (optional)')}
                    </label>
                    <input
                      id="kyc-safety"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          kycSafetyName: e.target.files?.[0]?.name || '',
                        })
                      }
                      className="block w-full text-xs text-text-secondary file:mr-3 file:min-h-[44px] file:px-4 file:rounded-lg file:border-0 file:bg-lake-light file:text-lake-dark file:font-semibold hover:file:bg-lake/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
                    />
                  </div>
                  <p className="text-xs text-text-muted">
                    {t('auth.kycHelper', 'Accepted formats: PDF, JPG, PNG (max 5MB).')}
                  </p>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <Card>
                    <CardContent className="pt-5 space-y-2 text-xs">
                      <h2 className="text-sm font-bold text-text-primary">
                        {t('auth.reviewHeading', 'Review your application')}
                      </h2>
                      <p>
                        <strong>{t('auth.fullName')}:</strong> {formData.name}
                      </p>
                      <p>
                        <strong>{t('auth.email')}:</strong> {formData.email}
                      </p>
                      <p>
                        <strong>{t('auth.phone')}:</strong> {formData.phone}
                      </p>
                      <p>
                        <strong>{t('auth.businessName')}:</strong> {formData.businessName}
                      </p>
                      <p>
                        <strong>{t('auth.operatingLocation')}:</strong> {formData.location}
                      </p>
                      {formData.kycLicenseName && (
                        <p>
                          <strong>{t('auth.businessLicense')}:</strong> {formData.kycLicenseName}
                        </p>
                      )}
                    </CardContent>
                  </Card>

                  <div>
                    <label className="inline-flex items-start gap-2.5 min-h-[44px] py-2 cursor-pointer text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        checked={formData.agreedToTerms}
                        onChange={(e) =>
                          setFormData({ ...formData, agreedToTerms: e.target.checked })
                        }
                        className="mt-0.5 w-4 h-4 rounded border-surface-border text-lake focus-visible:ring-2 focus-visible:ring-lake"
                      />
                      <span>{t('auth.agreeTerms')}</span>
                    </label>
                    {errors.agreedToTerms && (
                      <p className="text-xs text-danger font-medium">{errors.agreedToTerms}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2">
                {step > 1 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep((prev) => (prev - 1) as Step)}
                  >
                    {t('auth.prevStep', 'Back')}
                  </Button>
                ) : (
                  <span />
                )}

                {step < 4 ? (
                  <Button type="button" variant="primary" onClick={handleNext}>
                    {t('auth.nextStep', 'Continue')}
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={loading}
                    disabled={loading}
                  >
                    {loading
                      ? t('auth.creatingAccount', 'Creating Account...')
                      : t('auth.submitApplication', 'Submit Application')}
                  </Button>
                )}
              </div>

              <div className="pt-4 border-t border-surface-border text-center text-xs text-text-secondary">
                {t('auth.haveAccount', 'Already have an account?')}{' '}
                <Link href="/vendor/login" className="font-semibold text-lake hover:underline">
                  {t('auth.vendorPortalLink', 'Vendor Portal Login')}
                </Link>
              </div>
            </form>
          </div>
        )}
      </AuthSplitLayout>
    </PublicLayout>
  )
}
