import React, { useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { AuthSplitLayout } from '@/components/auth/AuthSplitLayout'
import { Alert, Badge, Button, Card, CardContent, Input, Select, Textarea } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { useToast } from '@/contexts/ToastContext'
import {
  validateEmail,
  validateOptionalPhone,
  validatePassword,
} from '@/lib/validation/authValidation'

type Step = 1 | 2 | 3 | 4

const DRAFT_STORAGE_KEY = 'lttms_vendor_register_draft'

const PILOT_CATEGORY_OPTIONS = [
  { value: 'eco_lodge', label: 'Eco-lodge' },
  { value: 'boat_tour', label: 'Boat tour' },
  { value: 'monastery_cultural', label: 'Monastery & cultural visit' },
  { value: 'nature_bird_walk', label: 'Nature & bird walk' },
]

const TOURISM_LICENSE_REQUIRED = new Set(['eco_lodge', 'boat_tour', 'monastery_cultural'])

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
    businessType: 'boat_tour',
    location: 'Bahir Dar Harbor / Lake Shore',
    businessDesc: '',
    contactLanguage: 'en' as 'en' | 'am',
    tradeLicenseNumber: '',
    tourismLicenseNumber: '',
    smsNumber: '',
    telegramChatId: '',
    agreedToTerms: false,
  })
  const [draftRestored, setDraftRestored] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
      if (!raw) return
      const saved = JSON.parse(raw)
      if (saved && typeof saved === 'object') {
        setFormData((prev) => ({
          ...prev,
          name: typeof saved.name === 'string' ? saved.name : prev.name,
          email: typeof saved.email === 'string' ? saved.email : prev.email,
          phone: typeof saved.phone === 'string' ? saved.phone : prev.phone,
          businessName: typeof saved.businessName === 'string' ? saved.businessName : prev.businessName,
          businessType:
            PILOT_CATEGORY_OPTIONS.some((c) => c.value === saved.businessType)
              ? saved.businessType
              : prev.businessType,
          location: typeof saved.location === 'string' ? saved.location : prev.location,
          businessDesc: typeof saved.businessDesc === 'string' ? saved.businessDesc : prev.businessDesc,
          contactLanguage: saved.contactLanguage === 'am' ? 'am' : 'en',
          tradeLicenseNumber:
            typeof saved.tradeLicenseNumber === 'string' ? saved.tradeLicenseNumber : prev.tradeLicenseNumber,
          tourismLicenseNumber:
            typeof saved.tourismLicenseNumber === 'string'
              ? saved.tourismLicenseNumber
              : prev.tourismLicenseNumber,
          smsNumber: typeof saved.smsNumber === 'string' ? saved.smsNumber : prev.smsNumber,
          telegramChatId:
            typeof saved.telegramChatId === 'string' ? saved.telegramChatId : prev.telegramChatId,
        }))
        if ([1, 2, 3, 4].includes(saved.step)) {
          setStep(saved.step as Step)
        }
        setDraftRestored(true)
      }
    } catch {
      // Ignore malformed draft
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || submitted) return
    // Store non-sensitive draft fields only; never store password, confirmPassword, or files.
    const nonSensitiveDraft = {
      step,
      name: formData.name,
      email: formData.email,
      phone: formData.phone,
      businessName: formData.businessName,
      businessType: formData.businessType,
      location: formData.location,
      businessDesc: formData.businessDesc,
      contactLanguage: formData.contactLanguage,
      tradeLicenseNumber: formData.tradeLicenseNumber,
      tourismLicenseNumber: formData.tourismLicenseNumber,
      smsNumber: formData.smsNumber,
      telegramChatId: formData.telegramChatId,
    }
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(nonSensitiveDraft))
    } catch {
      // Ignore storage quota errors
    }
  }, [
    submitted,
    step,
    formData.name,
    formData.email,
    formData.phone,
    formData.businessName,
    formData.businessType,
    formData.location,
    formData.businessDesc,
    formData.contactLanguage,
    formData.tradeLicenseNumber,
    formData.tourismLicenseNumber,
    formData.smsNumber,
    formData.telegramChatId,
  ])

  const clearDraft = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY)
    }
    setDraftRestored(false)
  }

  const steps: { id: Step; label: string }[] = [
    { id: 1, label: t('auth.stepAccount', 'Account') },
    { id: 2, label: t('auth.stepBusiness', 'Business info') },
    { id: 3, label: t('auth.stepLicences', 'Licences & alerts') },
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
    if (!formData.location.trim()) {
      nextErrors.location = 'Operating location is required'
    }
    setErrors((prev) => ({ ...prev, ...nextErrors }))
    return Object.values(nextErrors).every((v) => !v)
  }

  const validateStep3 = () => {
    const nextErrors: Record<string, string | undefined> = {}
    if (!formData.tradeLicenseNumber.trim()) {
      nextErrors.tradeLicenseNumber = 'Trade licence number is required'
    }
    if (
      TOURISM_LICENSE_REQUIRED.has(formData.businessType) &&
      !formData.tourismLicenseNumber.trim()
    ) {
      nextErrors.tourismLicenseNumber = 'Tourism licence number is required for this category'
    }
    if (formData.smsNumber.trim()) {
      const phoneKey = validateOptionalPhone(formData.smsNumber)
      if (phoneKey) nextErrors.smsNumber = t(`auth.${phoneKey}`)
    }
    setErrors((prev) => ({ ...prev, ...nextErrors }))
    return Object.values(nextErrors).every((v) => !v)
  }

  const handleNext = () => {
    setError('')
    if (step === 1 && !validateStep1()) return
    if (step === 2 && !validateStep2()) return
    if (step === 3 && !validateStep3()) return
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
        location: formData.location.trim(),
        businessDesc: formData.businessDesc.trim() || undefined,
        contactLanguage: formData.contactLanguage,
        tradeLicenseNumber: formData.tradeLicenseNumber.trim(),
        tourismLicenseNumber: formData.tourismLicenseNumber.trim() || undefined,
        smsNumber: formData.smsNumber.trim() || formData.phone.trim(),
        telegramChatId: formData.telegramChatId.trim() || undefined,
        consentAccepted: true,
        consentNoticeVersion: '2026-12-v1',
      })

      clearDraft()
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
                'Your vendor application has been submitted. Please check your email to verify your account before signing in.'
              )}
            </p>
            <div className="pt-2">
              <Link
                href="/login?redirect=/vendor/verification"
                className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                {t('auth.signIn', 'Sign In to Upload KYC Documents')}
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

            {draftRestored && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-lake-light/60 border border-lake/20 text-xs text-lake-dark">
                <span>Saved progress restored (passwords are never saved locally).</span>
                <button
                  type="button"
                  onClick={clearDraft}
                  className="min-h-[44px] px-2 font-semibold underline hover:no-underline shrink-0"
                >
                  Clear draft
                </button>
              </div>
            )}

            {error && <Alert variant="danger">{error}</Alert>}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {step === 1 && (
                <>
                  <Input
                    label={t('auth.fullName', 'Full Name')}
                    name="name"
                    autoComplete="name"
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
                    autoComplete="email"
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
                  <div>
                    <Input
                      label={t('auth.phone', 'Phone Number')}
                      type="tel"
                      name="phone"
                      autoComplete="tel"
                      required
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      error={errors.phone}
                      placeholder="+251 9XX XXX XXX"
                    />
                    <p className="text-[11px] text-text-muted mt-1">
                      Why we ask: Used to contact you about bookings and urgent Lake Tana weather or safety alerts.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label={t('auth.password', 'Password')}
                      type="password"
                      name="password"
                      autoComplete="new-password"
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
                      autoComplete="new-password"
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
                    autoComplete="organization"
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
                    options={PILOT_CATEGORY_OPTIONS}
                  />
                  <Input
                    label={t('auth.operatingLocation', 'Operating Location')}
                    name="location"
                    required
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                    error={errors.location}
                  />
                  <Textarea
                    label={t('auth.businessDesc', 'Short Business Description')}
                    name="businessDesc"
                    rows={3}
                    value={formData.businessDesc}
                    onChange={(e) => setFormData({ ...formData, businessDesc: e.target.value })}
                    placeholder="Describe your boat tours, eco-lodge, cultural visits, or bird walks..."
                  />
                  <Select
                    label={t('auth.contactLanguage', 'Preferred Contact Language')}
                    name="contactLanguage"
                    value={formData.contactLanguage}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        contactLanguage: e.target.value === 'am' ? 'am' : 'en',
                      })
                    }
                    options={[
                      { value: 'en', label: 'English' },
                      { value: 'am', label: 'አማርኛ (Amharic)' },
                    ]}
                  />
                </>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <Input
                      label="Trade Licence Number"
                      name="tradeLicenseNumber"
                      required
                      value={formData.tradeLicenseNumber}
                      onChange={(e) =>
                        setFormData({ ...formData, tradeLicenseNumber: e.target.value })
                      }
                      error={errors.tradeLicenseNumber}
                      placeholder="e.g. TL-AMH-2026-1042"
                    />
                    <p className="text-[11px] text-text-muted mt-1">
                      Why we ask: Required by Ethiopian tourism regulations to verify licensed operators before publishing services.
                    </p>
                  </div>
                  <Input
                    label={
                      TOURISM_LICENSE_REQUIRED.has(formData.businessType)
                        ? 'Tourism Licence Number'
                        : 'Tourism Licence Number (Optional for Nature & Bird Walks)'
                    }
                    name="tourismLicenseNumber"
                    required={TOURISM_LICENSE_REQUIRED.has(formData.businessType)}
                    value={formData.tourismLicenseNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, tourismLicenseNumber: e.target.value })
                    }
                    error={errors.tourismLicenseNumber}
                    placeholder="e.g. TB-BDR-8841"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label="SMS Alert Number (Optional)"
                      name="smsNumber"
                      type="tel"
                      value={formData.smsNumber}
                      onChange={(e) => setFormData({ ...formData, smsNumber: e.target.value })}
                      error={errors.smsNumber}
                      placeholder="+251 9XX XXX XXX"
                    />
                    <Input
                      label="Telegram Chat ID (Optional)"
                      name="telegramChatId"
                      value={formData.telegramChatId}
                      onChange={(e) => setFormData({ ...formData, telegramChatId: e.target.value })}
                      placeholder="e.g. 123456789"
                    />
                  </div>
                  <div className="p-3.5 rounded-lg bg-lake-light/50 border border-lake/20 text-xs text-text-secondary space-y-1">
                    <p className="font-semibold text-lake-dark">
                      Document Upload Happens After Email Verification
                    </p>
                    <p>
                      For your security, licence scans and owner ID files (Trade Licence, Tourism
                      Licence, and Owner ID — PDF, JPG, or PNG up to 5 MB) are uploaded in the
                      protected <strong>/vendor/verification</strong> portal right after you verify
                      your email and sign in.
                    </p>
                  </div>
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
                        <strong>{t('auth.businessCategory')}:</strong>{' '}
                        {PILOT_CATEGORY_OPTIONS.find((c) => c.value === formData.businessType)?.label ||
                          formData.businessType}
                      </p>
                      <p>
                        <strong>{t('auth.operatingLocation')}:</strong> {formData.location}
                      </p>
                      <p>
                        <strong>Contact Language:</strong>{' '}
                        {formData.contactLanguage === 'am' ? 'አማርኛ (Amharic)' : 'English'}
                      </p>
                      <p>
                        <strong>Trade Licence No.:</strong> {formData.tradeLicenseNumber}
                      </p>
                      {formData.tourismLicenseNumber && (
                        <p>
                          <strong>Tourism Licence No.:</strong> {formData.tourismLicenseNumber}
                        </p>
                      )}
                      {(formData.smsNumber || formData.telegramChatId) && (
                        <p>
                          <strong>Alerts:</strong>{' '}
                          {[
                            formData.smsNumber ? `SMS (${formData.smsNumber})` : null,
                            formData.telegramChatId ? `Telegram (${formData.telegramChatId})` : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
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
