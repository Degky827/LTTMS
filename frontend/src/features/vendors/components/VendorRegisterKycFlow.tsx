import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { normalizeEthiopianPhoneInput } from '@/lib/vendor/kycHelpers';
import { compressImageForUpload } from '@/lib/offline/imageCompress';

type VendorTypeId = 'rental_owner' | 'boat_fisher' | 'shore_fisher' | 'general';
type AlertChannel = 'sms' | 'telegram' | 'web';

interface PermitRule {
  id: string;
  vendorType: string;
  ruleKey: string;
  requiredPermitTypes: string[];
  matchMode: 'any' | 'all';
  enabled: boolean;
}

interface DocEntry {
  fileRef: string;
  fileName: string;
  permitNumber: string;
  expiresAt: string;
  status: 'idle' | 'uploading' | 'uploaded' | 'error';
  error?: string;
}

const DRAFT_STORAGE_KEY = 'lttms_vendor_reg_draft_v1';
const QUEUE_STORAGE_KEY = 'lttms_vendor_reg_queue_v1';

const VENDOR_TYPE_CARDS: Array<{
  id: VendorTypeId;
  icon: string;
  labelKey: string;
  fallback: string;
}> = [
  { id: 'rental_owner', icon: '⛵', labelKey: 'auth.vregTypeRentalOwner', fallback: 'Rental owner' },
  { id: 'boat_fisher', icon: '🚣', labelKey: 'auth.vregTypeBoatFisher', fallback: 'Boat fisher' },
  { id: 'shore_fisher', icon: '🎣', labelKey: 'auth.vregTypeShoreFisher', fallback: 'Shore fisher' },
  { id: 'general', icon: '🏕️', labelKey: 'auth.vregTypeGeneral', fallback: 'Lodge / tour (general)' }
];

export default function VendorRegisterKycFlow() {
  const { user } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const isProxyMode = Boolean(user && (user.role === 'admin' || user.role === 'cooperative_leader'));

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [vendorType, setVendorType] = useState<VendorTypeId>('rental_owner');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [location, setLocation] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [preferredChannel, setPreferredChannel] = useState<AlertChannel>('sms');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [rules, setRules] = useState<PermitRule[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);
  const [docsByType, setDocsByType] = useState<Record<string, DocEntry>>({});

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [offlineQueuedMsg, setOfflineQueuedMsg] = useState('');
  const [submittedResult, setSubmittedResult] = useState<{
    vendorId: string;
    verificationStatus: string;
    proxyConsentRequired?: boolean;
    emailVerificationSent?: boolean;
  } | null>(null);

  const phoneState = normalizeEthiopianPhoneInput(phone);

  // Restore draft on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.vendorType) setVendorType(d.vendorType);
      if (d.fullName) setFullName(d.fullName);
      if (d.phone) setPhone(d.phone);
      if (d.businessName) setBusinessName(d.businessName);
      if (d.location) setLocation(d.location);
      if (d.email) setEmail(d.email);
      if (d.preferredChannel) setPreferredChannel(d.preferredChannel);
      if (d.telegramChatId) setTelegramChatId(d.telegramChatId);
      if (d.docsByType) setDocsByType(d.docsByType);
    } catch {
      // ignore corrupted draft
    }
  }, []);

  // Persist draft whenever form data changes
  useEffect(() => {
    if (submittedResult) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          vendorType,
          fullName,
          phone,
          businessName,
          location,
          email,
          preferredChannel,
          telegramChatId,
          docsByType
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [vendorType, fullName, phone, businessName, location, email, preferredChannel, telegramChatId, docsByType, submittedResult]);

  // Flush queued offline submission when back online
  useEffect(() => {
    const flushQueue = async () => {
      try {
        const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
        if (!raw) return;
        const payload = JSON.parse(raw);
        const res = await apiClient.post<{ success: boolean; data: any }>(API_ENDPOINTS.VENDORS.REGISTER, payload);
        if (res?.success) {
          localStorage.removeItem(QUEUE_STORAGE_KEY);
          localStorage.removeItem(DRAFT_STORAGE_KEY);
          setOfflineQueuedMsg('');
          setSubmittedResult(res.data);
        }
      } catch {
        // keep queued until next online event
      }
    };
    window.addEventListener('online', flushQueue);
    return () => window.removeEventListener('online', flushQueue);
  }, []);

  // Load permit rules dynamically whenever vendorType changes
  useEffect(() => {
    let active = true;
    setLoadingRules(true);
    apiClient
      .get<{ success: boolean; data: PermitRule[] }>(
        `${API_ENDPOINTS.VENDORS.PERMIT_RULES}?vendor_type=${encodeURIComponent(vendorType)}`
      )
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res?.data)) {
          setRules(res.data);
        } else {
          setRules([]);
        }
      })
      .catch(() => {
        if (!active) return;
        setRules([]);
      })
      .finally(() => {
        if (active) setLoadingRules(false);
      });
    return () => {
      active = false;
    };
  }, [vendorType]);

  const requiredDocTypes = useMemo(() => {
    const set = new Set<string>();
    for (const r of rules) {
      if (!r.enabled) continue;
      for (const pt of r.requiredPermitTypes || []) set.add(pt);
    }
    return Array.from(set);
  }, [rules]);

  const handleFileUpload = async (permitType: string, file: File | undefined) => {
    if (!file) return;
    const allowedExt = /\.(jpe?g|png|pdf)$/i;
    if (!allowedExt.test(file.name) && !['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      setDocsByType((prev) => ({
        ...prev,
        [permitType]: {
          ...(prev[permitType] || { fileRef: '', fileName: '', permitNumber: '', expiresAt: '' }),
          status: 'error',
          error: 'Only JPG, PNG, or PDF files are allowed'
        }
      }));
      return;
    }

    setDocsByType((prev) => ({
      ...prev,
      [permitType]: {
        ...(prev[permitType] || { fileRef: '', fileName: file.name, permitNumber: '', expiresAt: '' }),
        fileName: file.name,
        status: 'uploading',
        error: undefined
      }
    }));

    try {
      let uploadBlob: Blob = file;
      if (file.type.startsWith('image/')) {
        try {
          const compressed = await compressImageForUpload(file);
          uploadBlob = compressed.blob;
        } catch {
          uploadBlob = file;
        }
      }

      const fd = new FormData();
      fd.append('document', uploadBlob, file.name);
      const res = await apiClient.upload<{ success: boolean; data: { file_ref: string } }>(
        API_ENDPOINTS.VENDORS.UPLOAD_DOCUMENT,
        fd
      );

      if (res?.success && res.data?.file_ref) {
        setDocsByType((prev) => ({
          ...prev,
          [permitType]: {
            ...(prev[permitType] || { permitNumber: '', expiresAt: '' }),
            fileRef: res.data.file_ref,
            fileName: file.name,
            status: 'uploaded',
            error: undefined
          }
        }));
      }
    } catch (err: any) {
      setDocsByType((prev) => ({
        ...prev,
        [permitType]: {
          ...(prev[permitType] || { fileRef: '', fileName: file.name, permitNumber: '', expiresAt: '' }),
          status: 'error',
          error: err?.message || 'Upload failed'
        }
      }));
    }
  };

  const validateStep = (targetStep: 1 | 2 | 3 | 4) => {
    const errs: Record<string, string> = {};
    if (targetStep === 2) {
      if (fullName.trim().length < 2) errs.fullName = 'Full name is required (min 2 characters)';
      if (!phoneState.isValid) errs.phone = 'Valid Ethiopian phone (+251 or 09/07) is required';
      if (businessName.trim().length < 2) errs.businessName = 'Business or cooperative name is required';
      if (location.trim().length < 2) errs.location = 'Landing place or location is required';
      if (!isProxyMode && password.length < 8) errs.password = 'Password must be at least 8 characters';
    }
    if (targetStep === 3) {
      const nowMs = Date.now();
      for (const rule of rules) {
        if (!rule.enabled) continue;
        const reqs = rule.requiredPermitTypes || [];
        const hasAny = reqs.some((pt) => Boolean(docsByType[pt]?.fileRef));
        const hasAll = reqs.every((pt) => Boolean(docsByType[pt]?.fileRef));
        if ((rule.matchMode === 'any' && !hasAny) || (rule.matchMode !== 'any' && !hasAll)) {
          errs.documents = `Please upload required document(s): ${reqs.join(rule.matchMode === 'any' ? ' or ' : ', ')}`;
        }
      }
      for (const pt of requiredDocTypes) {
        const entry = docsByType[pt];
        if (entry?.expiresAt) {
          const expMs = new Date(entry.expiresAt).getTime();
          if (Number.isNaN(expMs) || expMs <= nowMs) {
            errs[`exp_${pt}`] = 'Expiry date must be in the future';
          }
        }
      }
    }
    if (targetStep === 4) {
      if (!consentAccepted) errs.consent = 'You must accept the privacy notice and consent terms';
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    setSubmitError('');
    if (!validateStep(step)) return;
    setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s));
  };

  const handleBack = () => {
    setFieldErrors({});
    setSubmitError('');
    setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    setOfflineQueuedMsg('');
    if (!validateStep(2) || !validateStep(3) || !validateStep(4)) return;

    const documents = requiredDocTypes
      .map((pt) => {
        const entry = docsByType[pt];
        if (!entry?.fileRef) return null;
        return {
          permit_type: pt,
          file_ref: entry.fileRef,
          permit_number: entry.permitNumber || undefined,
          expires_at: entry.expiresAt || undefined
        };
      })
      .filter(Boolean);

    const payload = {
      vendor_type: vendorType,
      full_name: fullName.trim(),
      phone: phoneState.normalized,
      business_name: businessName.trim(),
      location: location.trim(),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(password ? { password } : {}),
      preferred_channel: preferredChannel,
      ...(preferredChannel === 'telegram' && telegramChatId.trim() ? { telegram_chat_id: telegramChatId.trim() } : {}),
      contact_language: language === 'am' ? 'am' : 'en',
      consent_accepted: true,
      documents
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(payload));
      setOfflineQueuedMsg(t('auth.vregOfflineQueued', 'Saved, will send when you are online.'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.post<{ success: boolean; data: any }>(API_ENDPOINTS.VENDORS.REGISTER, payload);
      if (res?.success) {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
        localStorage.removeItem(QUEUE_STORAGE_KEY);
        setSubmittedResult(res.data);
      }
    } catch (err: any) {
      if (err?.isNetworkError || err?.code === 'ERR_NETWORK') {
        localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(payload));
        setOfflineQueuedMsg(t('auth.vregOfflineQueued', 'Saved, will send when you are online.'));
      } else {
        setSubmitError(err?.message || 'Registration failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCard = VENDOR_TYPE_CARDS.find((c) => c.id === vendorType);
  const stepsList: Array<{ num: 1 | 2 | 3 | 4; label: string }> = [
    { num: 1, label: t('auth.vregStep1Title', 'I am a') },
    { num: 2, label: t('auth.vregStep2Title', 'Your details') },
    { num: 3, label: t('auth.vregStep3Title', 'Documents') },
    { num: 4, label: t('auth.vregStep4Title', 'Alerts & Consent') }
  ];

  return (
    <div className="w-full max-w-[380px] lg:max-w-4xl mx-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden lg:grid lg:grid-cols-12">
      {/* Left Sidebar (Desktop) / Top Header (Mobile) */}
      <aside className="lg:col-span-4 bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 text-white p-5 lg:p-6 flex flex-col justify-between gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold tracking-tight">
              {t('auth.vregTitle', 'Vendor registration')}
            </h1>
            <div className="inline-flex rounded-lg border border-white/30 overflow-hidden shrink-0" role="group" aria-label="Language switch">
              <button
                type="button"
                onClick={() => setLanguage('am')}
                aria-pressed={language === 'am'}
                className={`min-h-[38px] px-2.5 text-xs font-semibold transition-colors ${
                  language === 'am' ? 'bg-white text-emerald-900' : 'bg-transparent text-white hover:bg-white/10'
                }`}
              >
                አማርኛ
              </button>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                aria-pressed={language === 'en'}
                className={`min-h-[38px] px-2.5 text-xs font-semibold transition-colors ${
                  language === 'en' ? 'bg-white text-emerald-900' : 'bg-transparent text-white hover:bg-white/10'
                }`}
              >
                EN
              </button>
            </div>
          </div>

          {/* Stepper */}
          <nav aria-label="Registration steps" className="grid grid-cols-4 lg:grid-cols-1 gap-2 pt-1">
            {stepsList.map((s) => {
              const isActive = step === s.num;
              const isDone = step > s.num || Boolean(submittedResult);
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => {
                    if (s.num < step && !submittedResult) setStep(s.num);
                  }}
                  className={`flex items-center gap-2.5 p-2 rounded-xl text-left transition-colors ${
                    isActive
                      ? 'bg-white/20 text-white font-semibold'
                      : isDone
                        ? 'bg-white/10 text-emerald-100 hover:bg-white/15'
                        : 'text-emerald-100/70'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      isActive
                        ? 'bg-white text-emerald-900'
                        : isDone
                          ? 'bg-emerald-400 text-emerald-950'
                          : 'bg-white/15 text-white'
                    }`}
                  >
                    {isDone ? '✓' : s.num}
                  </span>
                  <span className="hidden lg:inline text-xs truncate">{s.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <p className="hidden lg:block text-[11px] text-emerald-100/90 leading-relaxed">
          {t('auth.vregReviewNote', 'An administrator will review your documents. You will get an SMS with the result.')}
        </p>
      </aside>

      {/* Right Content Panel */}
      <div className="lg:col-span-8 p-5 lg:p-7 flex flex-col justify-between">
        {submittedResult ? (
          <section className="space-y-4 py-6" aria-live="polite">
            <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <h2 className="text-lg font-bold text-emerald-900 dark:text-emerald-200">
                {t('auth.vregSubmittedTitle', 'Application submitted')}
              </h2>
              <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                {t('auth.vregSubmittedStatus', 'Status: Pending verification')} ({submittedResult.verificationStatus})
              </p>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {t('auth.vregCannotPublishNote', 'You cannot publish listings until an administrator approves your required permits.')}
              </p>
              {submittedResult.emailVerificationSent && (
                <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  {t('auth.checkEmailDesc', 'We sent a verification link to your email address. Please open it to activate your account.')}
                </p>
              )}
              {submittedResult.proxyConsentRequired && (
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  {t('auth.vregProxyNotice', 'Proxy registration: the fisher will receive an SMS code to confirm consent.')}
                </p>
              )}
            </div>
            <Link
              href="/vendor/login"
              className="inline-flex items-center justify-center w-full min-h-[48px] rounded-xl bg-emerald-700 text-white text-sm font-semibold"
            >
              {t('auth.vendorPortalLink', 'Vendor Portal Login')}
            </Link>
          </section>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col justify-between h-full space-y-5">
            {/* STEP 1 */}
            {step === 1 && (
              <section aria-labelledby="step1-heading" className="space-y-4">
                <h2 id="step1-heading" className="text-base font-bold text-slate-900 dark:text-white">
                  1. {t('auth.vregStep1Title', 'I am a')}
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  {VENDOR_TYPE_CARDS.map((card) => {
                    const selected = vendorType === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setVendorType(card.id)}
                        className={`min-h-[96px] p-4 rounded-xl border text-left flex flex-col justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                          selected
                            ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-100 font-semibold shadow-sm'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-emerald-500'
                        }`}
                      >
                        <span className="text-2xl" aria-hidden="true">{card.icon}</span>
                        <span className="text-xs sm:text-sm leading-tight">{t(card.labelKey, card.fallback)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* STEP 2 */}
            {step === 2 && (
              <section aria-labelledby="step2-heading" className="space-y-3">
                <h2 id="step2-heading" className="text-base font-bold text-slate-900 dark:text-white">
                  2. {t('auth.vregStep2Title', 'Your details')}
                </h2>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="vreg-full-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t('auth.vregFullName', 'Full name')} *
                    </label>
                    <input
                      id="vreg-full-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                    {fieldErrors.fullName && (
                      <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-1">{fieldErrors.fullName}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="vreg-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t('auth.vregPhone', 'Phone number (for SMS alerts)')} *
                    </label>
                    <input
                      id="vreg-phone"
                      type="tel"
                      inputMode="tel"
                      required
                      placeholder="+251911223344"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                    {fieldErrors.phone && (
                      <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-1">{fieldErrors.phone}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="vreg-biz-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t('auth.vregBusinessName', 'Business or cooperative name')} *
                    </label>
                    <input
                      id="vreg-biz-name"
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                    {fieldErrors.businessName && (
                      <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-1">{fieldErrors.businessName}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="vreg-location" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t('auth.vregLocation', 'Landing place or location')} *
                    </label>
                    <input
                      id="vreg-location"
                      type="text"
                      required
                      placeholder="Bahir Dar"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                    {fieldErrors.location && (
                      <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-1">{fieldErrors.location}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="vreg-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t('auth.vregEmailOptional', 'Email (optional)')}
                    </label>
                    <input
                      id="vreg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  {!isProxyMode && (
                    <div>
                      <label htmlFor="vreg-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t('auth.vregPassword', 'Password')} *
                      </label>
                      <input
                        id="vreg-password"
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                      />
                      {fieldErrors.password && (
                        <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-1">{fieldErrors.password}</p>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* STEP 3 */}
            {step === 3 && (
              <section aria-labelledby="step3-heading" className="space-y-3">
                <h2 id="step3-heading" className="text-base font-bold text-slate-900 dark:text-white">
                  3. {t('auth.vregStep3Title', 'Documents for')} {selectedCard ? t(selectedCard.labelKey, selectedCard.fallback) : vendorType}
                </h2>

                {loadingRules ? (
                  <p className="text-xs text-slate-500">{t('auth.vregLoadingDocs', 'Loading required documents...')}</p>
                ) : requiredDocTypes.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t('auth.vregNoDocsRequired', 'No permit documents required for this vendor type.')}
                  </p>
                ) : (
                  <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                    {requiredDocTypes.map((pt) => {
                      const entry = docsByType[pt] || {
                        fileRef: '',
                        fileName: '',
                        permitNumber: '',
                        expiresAt: '',
                        status: 'idle'
                      };
                      const updateMeta = (field: 'permitNumber' | 'expiresAt', val: string) =>
                        setDocsByType((prev) => ({
                          ...prev,
                          [pt]: { ...entry, [field]: val }
                        }));

                      return (
                        <div key={pt} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {t(`auth.permit_${pt}`, pt)}
                            </span>
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                                entry.status === 'uploaded'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {entry.status === 'uploaded'
                                ? t('auth.vregUploadedStatus', 'Uploaded')
                                : entry.status === 'uploading'
                                  ? '...'
                                  : t('auth.vregPendingStatus', 'Pending')}
                            </span>
                          </div>

                          <div>
                            <label htmlFor={`upload-${pt}`} className="sr-only">
                              {t('auth.vregUploadBtn', 'Upload')} {t(`auth.permit_${pt}`, pt)}
                            </label>
                            <input
                              id={`upload-${pt}`}
                              type="file"
                              accept=".jpg,.jpeg,.png,.pdf"
                              onChange={(e) => handleFileUpload(pt, e.target.files?.[0])}
                              className="w-full min-h-[44px] text-xs file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-700 file:text-white file:font-semibold"
                            />
                            {entry.fileName && (
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">{entry.fileName}</p>
                            )}
                            {entry.error && (
                              <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-0.5">{entry.error}</p>
                            )}
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                            <div>
                              <label htmlFor={`pnum-${pt}`} className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                                {t('auth.permitNumber', 'Permit Number')}
                              </label>
                              <input
                                id={`pnum-${pt}`}
                                type="text"
                                value={entry.permitNumber}
                                onChange={(e) => updateMeta('permitNumber', e.target.value)}
                                className="w-full min-h-[44px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label htmlFor={`pexp-${pt}`} className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                                {t('auth.permitExpiresAt', 'Expiry Date')}
                              </label>
                              <input
                                id={`pexp-${pt}`}
                                type="date"
                                value={entry.expiresAt}
                                onChange={(e) => updateMeta('expiresAt', e.target.value)}
                                className="w-full min-h-[44px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                              />
                              {fieldErrors[`exp_${pt}`] && (
                                <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-0.5">{fieldErrors[`exp_${pt}`]}</p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {fieldErrors.documents && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">{fieldErrors.documents}</p>
                )}
              </section>
            )}

            {/* STEP 4 */}
            {step === 4 && (
              <section aria-labelledby="step4-heading" className="space-y-4">
                <h2 id="step4-heading" className="text-base font-bold text-slate-900 dark:text-white">
                  4. {t('auth.vregStep4Title', 'How to get alerts')}
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  {(['sms', 'telegram', 'web'] as AlertChannel[]).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      aria-pressed={preferredChannel === ch}
                      onClick={() => setPreferredChannel(ch)}
                      className={`min-h-[44px] rounded-lg border text-xs font-semibold ${
                        preferredChannel === ch
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {ch === 'sms'
                        ? t('auth.vregAlertSms', 'SMS')
                        : ch === 'telegram'
                          ? t('auth.vregAlertTelegram', 'Telegram')
                          : t('auth.vregAlertWeb', 'Web')}
                    </button>
                  ))}
                </div>

                {preferredChannel === 'telegram' && (
                  <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-2">
                    <p className="text-xs text-sky-900 dark:text-sky-200">
                      {t('auth.vregTelegramHint', 'Open @LakeTanaBot on Telegram and tap Start, then paste your Chat ID below (optional).')}
                    </p>
                    <label htmlFor="vreg-tg-chat" className="sr-only">Telegram Chat ID</label>
                    <input
                      id="vreg-tg-chat"
                      type="text"
                      placeholder="Telegram Chat ID"
                      value={telegramChatId}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                )}

                <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label htmlFor="vreg-consent" className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[44px]">
                    <input
                      id="vreg-consent"
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-emerald-700 shrink-0"
                    />
                    <span>
                      {t('auth.vregConsentLabel', 'I agree to the privacy notice and consent to my data being used for booking, payment, and verification.')}{' '}
                      <Link href="/privacy-policy" className="underline text-emerald-700 dark:text-emerald-400">
                        {t('auth.vregFullNoticeLink', 'Read full privacy notice')}
                      </Link>
                    </span>
                  </label>
                  {fieldErrors.consent && (
                    <p role="alert" className="text-xs text-red-600 dark:text-red-400">{fieldErrors.consent}</p>
                  )}
                </div>
              </section>
            )}

            {submitError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                {submitError}
              </div>
            )}

            {offlineQueuedMsg && (
              <div role="status" className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                {offlineQueuedMsg}
              </div>
            )}

            {/* Step Navigation Footer */}
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={handleBack}
                  className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Back
                </button>
              ) : (
                <span />
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[44px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
                >
                  Next
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting || !consentAccepted}
                  className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold transition-colors"
                >
                  {submitting ? '...' : t('auth.vregSubmitBtn', 'Submit for verification')}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
