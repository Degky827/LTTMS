import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { apiClient } from '@/lib/api/client';
import { formatApiErrorMessage } from '@/lib/api/api-error';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  getEnumerationSafeOtpMessage,
  normalizeEthiopianPhoneInput
} from '@/lib/vendor/kycHelpers';

interface PrivacyNoticeData {
  version: string;
  isDraft: boolean;
  pendingLegalReview: boolean;
  notices: {
    en: { draftBanner: string; title: string; summary: string };
    am: { draftBanner: string; title: string; summary: string };
  };
}

export default function VendorRegisterKycFlow() {
  const router = useRouter();
  const { register, login, refreshSession } = useAuth();
  const { language, t } = useLanguage();

  const [phase, setPhase] = useState<'account' | 'otp' | 'email_link' | 'consent'>('account');
  const [verifyMethod, setVerifyMethod] = useState<'sms' | 'email'>('sms');
  const [vendorType, setVendorType] = useState<'general' | 'rental_owner' | 'boat_fisher' | 'shore_fisher'>('general');
  const [permitRules, setPermitRules] = useState<Array<{ vendorType: string; requiredPermitTypes: string[]; matchMode: string; enabled: boolean }>>([]);
  const [permitInputs, setPermitInputs] = useState<Record<string, { permitNumber: string; issuer: string; expiresAt: string; fileRef: string }>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [notice, setNotice] = useState<PrivacyNoticeData | null>(null);
  const [consentTerms, setConsentTerms] = useState(false);
  const [consentKyc, setConsentKyc] = useState(false);
  const [consentNotify, setConsentNotify] = useState(true);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const phoneState = normalizeEthiopianPhoneInput(phoneInput);

  useEffect(() => {
    apiClient
      .get<{ success: boolean; data: PrivacyNoticeData }>(API_ENDPOINTS.AUTH.PRIVACY_NOTICE)
      .then((res) => {
        if (res?.data) setNotice(res.data);
      })
      .catch(() => {});
    apiClient
      .get<{ success: boolean; data: Array<{ vendorType: string; requiredPermitTypes: string[]; matchMode: string; enabled: boolean }> }>(API_ENDPOINTS.VENDORS.PERMIT_RULES)
      .then((res) => {
        if (Array.isArray(res?.data)) setPermitRules(res.data);
      })
      .catch(() => {});
  }, []);

  const permitTypesForSelectedVendor = React.useMemo(() => {
    const matching = permitRules.filter((r) => r.enabled && r.vendorType === vendorType);
    const set = new Set<string>();
    for (const r of matching) {
      for (const pt of r.requiredPermitTypes || []) set.add(pt);
    }
    if (set.size === 0) {
      if (vendorType === 'shore_fisher' || vendorType === 'boat_fisher') {
        set.add('fishing_permit');
        set.add('cooperative_membership');
      } else if (vendorType === 'rental_owner') {
        set.add('vessel_registration');
      }
    }
    return Array.from(set);
  }, [permitRules, vendorType]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = setTimeout(() => setResendSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendSeconds]);

  const handleRegisterAndSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!phoneState.isValid) {
      setErrorMsg(t('kyc.phonePlaceholder'));
      return;
    }
    if (verifyMethod === 'email' && !email.trim()) {
      setErrorMsg(t('kyc.emailRequiredForLink'));
      return;
    }
    if (!consentTerms) {
      setErrorMsg(t('kyc.consentRequiredError'));
      return;
    }
    setLoading(true);
    try {
      const resolvedEmail = email.trim() || `${phoneState.normalized.replace('+', '')}@phone.laketana.et`;
      const permitsPayload = permitTypesForSelectedVendor
        .map((pt) => {
          const entry = permitInputs[pt];
          if (!entry || (!entry.permitNumber && !entry.issuer && !entry.fileRef && !entry.expiresAt)) return null;
          return {
            permitType: pt,
            permitNumber: entry.permitNumber || undefined,
            issuer: entry.issuer || undefined,
            fileRef: entry.fileRef || undefined,
            expiresAt: entry.expiresAt || undefined
          };
        })
        .filter(Boolean);
      await register({
        name: name.trim(),
        email: resolvedEmail,
        password,
        phone: phoneState.normalized,
        role: 'vendor',
        vendorType,
        ...(permitsPayload.length > 0 ? { permits: permitsPayload } : {}),
        consentAccepted: true,
        consentNoticeVersion: notice?.version || '2026-12-v1-draft'
      } as Parameters<typeof register>[0]);
      if (verifyMethod === 'sms') {
        await apiClient.post(API_ENDPOINTS.AUTH.OTP_SEND, {
          phone: phoneState.normalized,
          purpose: 'register'
        });
        setResendSeconds(60);
        setStatusMsg(t('kyc.otpGenericSent'));
        setPhase('otp');
      } else {
        setResendSeconds(60);
        setStatusMsg(t('kyc.emailLinkSentNotice'));
        setPhase('email_link');
      }
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: string };
      const detailedMsg = formatApiErrorMessage(err);
      setErrorMsg(
        getEnumerationSafeOtpMessage(apiErr?.status, apiErr?.code, {
          genericSent: t('kyc.otpGenericSent'),
          rateLimited: t('kyc.otpLockoutGeneric'),
          invalidOrExpired: detailedMsg || t('kyc.otpInvalidGeneric')
        })
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendSeconds > 0) return;
    setErrorMsg('');
    setLoading(true);
    try {
      await apiClient.post(API_ENDPOINTS.AUTH.OTP_SEND, {
        phone: phoneState.normalized,
        purpose: 'register'
      });
      setResendSeconds(60);
      setStatusMsg(t('kyc.otpGenericSent'));
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: string };
      setErrorMsg(
        getEnumerationSafeOtpMessage(apiErr?.status, apiErr?.code, {
          genericSent: t('kyc.otpGenericSent'),
          rateLimited: t('kyc.otpLockoutGeneric'),
          invalidOrExpired: t('kyc.otpInvalidGeneric')
        })
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      await apiClient.post(API_ENDPOINTS.AUTH.OTP_VERIFY, {
        phone: phoneState.normalized,
        code: otpCode.trim(),
        purpose: 'register'
      });
      const resolvedEmail = email.trim() || `${phoneState.normalized.replace('+', '')}@phone.laketana.et`;
      await login({ email: resolvedEmail, password });
      await refreshSession().catch(() => {});
      setPhase('consent');
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: string };
      setErrorMsg(
        getEnumerationSafeOtpMessage(apiErr?.status, apiErr?.code, {
          genericSent: t('kyc.otpGenericSent'),
          rateLimited: t('kyc.otpLockoutGeneric'),
          invalidOrExpired: t('kyc.otpInvalidGeneric')
        })
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendEmailLink = async () => {
    if (resendSeconds > 0) return;
    setErrorMsg('');
    setLoading(true);
    try {
      await apiClient.post(API_ENDPOINTS.AUTH.RESEND_VERIFICATION, { email: email.trim() });
      setResendSeconds(60);
      setStatusMsg(t('kyc.emailLinkSentNotice'));
    } catch (err: unknown) {
      const apiErr = err as { message?: string };
      setErrorMsg(apiErr?.message || t('kyc.emailNotYetVerified'));
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmEmailLink = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      await login({ email: email.trim(), password });
      await refreshSession().catch(() => {});
      setPhase('consent');
    } catch {
      setErrorMsg(t('kyc.emailNotYetVerified'));
    } finally {
      setLoading(false);
    }
  };

  const handleRecordConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!consentKyc) {
      setErrorMsg(t('kyc.consentRequiredError'));
      return;
    }
    setLoading(true);
    try {
      const noticeVersion = notice?.version || '2026-12-v1-draft';
      await apiClient.post(API_ENDPOINTS.AUTH.CONSENTS, {
        purpose: 'kyc_processing',
        noticeVersion,
        granted: true
      });
      if (consentNotify) {
        await apiClient.post(API_ENDPOINTS.AUTH.CONSENTS, {
          purpose: 'notifications_sms_telegram',
          noticeVersion,
          granted: true
        });
      }
      await router.push('/vendor/onboarding');
    } catch (err: unknown) {
      const apiErr = err as { message?: string };
      setErrorMsg(apiErr?.message || t('kyc.consentRequiredError'));
    } finally {
      setLoading(false);
    }
  };

  const activeNotice = language === 'am' ? notice?.notices.am : notice?.notices.en;

  return (
    <div className="max-w-lg mx-auto p-4 sm:p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5 leading-relaxed">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t('nav.register')}</h1>
        <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200 font-medium">
          {phase === 'account' ? '1 / 3' : phase === 'otp' ? '2 / 3' : '3 / 3'}
        </span>
      </div>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200 text-sm">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="p-3 rounded-lg bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200 text-sm">
          {statusMsg}
        </div>
      )}

      {phase === 'account' && (
        <form onSubmit={handleRegisterAndSendOtp} className="space-y-4">
          <div>
            <label htmlFor="reg-vendor-type" className="block text-sm font-medium mb-1">
              {t('auth.vendorType', 'Vendor Type')}
            </label>
            <select
              id="reg-vendor-type"
              value={vendorType}
              onChange={(e) => setVendorType(e.target.value as typeof vendorType)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <option value="general">{t('auth.vendorTypeGeneral', 'General Tourism Vendor')}</option>
              <option value="rental_owner">{t('auth.vendorTypeRentalOwner', 'Boat / Equipment Rental Owner')}</option>
              <option value="boat_fisher">{t('auth.vendorTypeBoatFisher', 'Boat Fisher')}</option>
              <option value="shore_fisher">{t('auth.vendorTypeShoreFisher', 'Shore Fisher')}</option>
            </select>
          </div>

          {permitTypesForSelectedVendor.length > 0 && (
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t('auth.permitsSectionTitle', 'Required Permits & Licences')}
              </p>
              {permitTypesForSelectedVendor.map((pt) => {
                const entry = permitInputs[pt] || { permitNumber: '', issuer: '', expiresAt: '', fileRef: '' };
                const updateEntry = (field: keyof typeof entry, val: string) =>
                  setPermitInputs((prev) => ({
                    ...prev,
                    [pt]: { ...entry, [field]: val }
                  }));
                return (
                  <div key={pt} className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-2 first:border-t-0 first:pt-0">
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      {t(`auth.permit_${pt}`, pt)}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder={t('auth.permitNumber', 'Permit Number')}
                        value={entry.permitNumber}
                        onChange={(e) => updateEntry('permitNumber', e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder={t('auth.permitIssuer', 'Issuing Authority')}
                        value={entry.issuer}
                        onChange={(e) => updateEntry('issuer', e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="date"
                        aria-label={t('auth.permitExpiresAt', 'Expiry Date')}
                        value={entry.expiresAt}
                        onChange={(e) => updateEntry('expiresAt', e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder={t('auth.permitFileRef', 'Document / File Reference')}
                        value={entry.fileRef}
                        onChange={(e) => updateEntry('fileRef', e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <label htmlFor="reg-name" className="block text-sm font-medium mb-1">
              {t('kyc.ownerNameLabel')}
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
          </div>

          <div>
            <label htmlFor="reg-phone" className="block text-sm font-medium mb-1">
              {t('kyc.phoneLabel')}
            </label>
            <input
              id="reg-phone"
              type="tel"
              inputMode="tel"
              required
              placeholder={t('kyc.phonePlaceholder')}
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
            {phoneInput && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {t('kyc.normalizedPhonePreview')}: <span className="font-mono">{phoneState.normalized}</span>
              </p>
            )}
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-sm font-medium mb-1">
              {verifyMethod === 'email' ? 'Email *' : 'Email (Optional)'}
            </label>
            <input
              id="reg-email"
              type="email"
              required={verifyMethod === 'email'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
          </div>

          <div>
            <span className="block text-sm font-medium mb-1">{t('kyc.verifyMethodLabel')}</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVerifyMethod('sms')}
                className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold ${
                  verifyMethod === 'sms'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700'
                }`}
              >
                {t('kyc.verifyViaSms')}
              </button>
              <button
                type="button"
                onClick={() => setVerifyMethod('email')}
                className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold ${
                  verifyMethod === 'email'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700'
                }`}
              >
                {t('kyc.verifyViaEmail')}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-medium mb-1">
              {t('designSystem.passwordLabel')}
            </label>
            <input
              id="reg-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
          </div>

          <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input
              id="reg-consent-terms"
              type="checkbox"
              checked={consentTerms}
              onChange={(e) => setConsentTerms(e.target.checked)}
              className="mt-1 h-5 w-5 rounded border-slate-400 text-emerald-700 focus:ring-emerald-600"
            />
            <span className="text-xs text-slate-700 dark:text-slate-200">
              {activeNotice?.draftBanner || t('kyc.consentSectionTitle')}
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            {loading ? '...' : verifyMethod === 'sms' ? t('kyc.sendOtpBtn') : t('kyc.verifyViaEmail')}
          </button>
        </form>
      )}

      {phase === 'email_link' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200">{t('kyc.emailLinkSentNotice')}</p>
          <button
            type="button"
            disabled={loading}
            onClick={handleConfirmEmailLink}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            {t('kyc.emailLinkConfirmedBtn')}
          </button>
          <button
            type="button"
            disabled={resendSeconds > 0 || loading}
            onClick={handleResendEmailLink}
            className="w-full min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            {resendSeconds > 0
              ? t('kyc.otpResendCountdown').replace('{seconds}', String(resendSeconds))
              : t('kyc.resendEmailLinkBtn')}
          </button>
        </div>
      )}

      {phase === 'otp' && (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div>
            <label htmlFor="reg-otp" className="block text-sm font-medium mb-1">
              {t('kyc.otpLabel')}
            </label>
            <input
              id="reg-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full min-h-[44px] px-3 py-2 text-center tracking-widest text-lg font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
          </div>

          <button
            type="submit"
            disabled={loading || otpCode.length !== 6}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            {t('kyc.verifyOtpBtn')}
          </button>

          <button
            type="button"
            disabled={resendSeconds > 0 || loading}
            onClick={handleResendOtp}
            className="w-full min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            {resendSeconds > 0
              ? t('kyc.otpResendCountdown').replace('{seconds}', String(resendSeconds))
              : t('kyc.sendOtpBtn')}
          </button>
        </form>
      )}

      {phase === 'consent' && (
        <form onSubmit={handleRecordConsent} className="space-y-4">
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                {t('kyc.consentSectionTitle')}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900 text-amber-950 dark:text-amber-100">
                {t('kyc.consentDraftBadge')}
              </span>
            </div>
            <p className="text-xs text-amber-900 dark:text-amber-100">
              {activeNotice?.draftBanner}
            </p>
            <p className="text-xs text-slate-700 dark:text-slate-200">
              {activeNotice?.summary}
            </p>
          </div>

          <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input
              type="checkbox"
              checked={consentKyc}
              onChange={(e) => setConsentKyc(e.target.checked)}
              className="mt-1 h-5 w-5 rounded border-slate-400 text-emerald-700 focus:ring-emerald-600"
            />
            <span className="text-sm text-slate-800 dark:text-slate-100">{t('kyc.consentKycLabel')}</span>
          </label>

          <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input
              type="checkbox"
              checked={consentNotify}
              onChange={(e) => setConsentNotify(e.target.checked)}
              className="mt-1 h-5 w-5 rounded border-slate-400 text-emerald-700 focus:ring-emerald-600"
            />
            <span className="text-sm text-slate-800 dark:text-slate-100">{t('kyc.consentNotifyLabel')}</span>
          </label>

          <button
            type="submit"
            disabled={loading || !consentKyc}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            {t('kyc.grantConsentBtn')}
          </button>
        </form>
      )}
    </div>
  );
}
