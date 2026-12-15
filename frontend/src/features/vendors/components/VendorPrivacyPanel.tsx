import React, { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';

export default function VendorPrivacyPanel() {
  const { logout } = useAuth();
  const { language, t } = useLanguage();
  const [notice, setNotice] = useState<{
    version: string;
    notices: { en: { draftBanner: string; summary: string }; am: { draftBanner: string; summary: string } };
  } | null>(null);
  const [kycGranted, setKycGranted] = useState<boolean | null>(null);
  const [deletionReason, setDeletionReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    apiClient
      .get<{ success: boolean; data: typeof notice }>(API_ENDPOINTS.AUTH.PRIVACY_NOTICE)
      .then((res) => res?.data && setNotice(res.data))
      .catch(() => {});
    apiClient
      .get<{ success: boolean; data: { consents: Record<string, { granted: boolean }> } }>(
        API_ENDPOINTS.AUTH.CONSENTS
      )
      .then((res) => {
        const c = res?.data?.consents?.kyc_processing;
        if (c) setKycGranted(Boolean(c.granted));
      })
      .catch(() => {});
  }, []);

  const handleExport = async () => {
    setErr('');
    try {
      const res = await apiClient.get<Record<string, unknown>>(API_ENDPOINTS.AUTH.EXPORT_DATA);
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lttms-my-data.json';
      a.click();
      URL.revokeObjectURL(url);
      setMsg(t('kyc.exportDataBtn'));
    } catch {
      setErr('Export failed');
    }
  };

  const handleToggleConsent = async () => {
    setErr('');
    setMsg('');
    try {
      const endpoint = kycGranted ? API_ENDPOINTS.AUTH.CONSENTS_WITHDRAW : API_ENDPOINTS.AUTH.CONSENTS;
      await apiClient.post(endpoint, {
        purpose: 'kyc_processing',
        noticeVersion: notice?.version || '2026-12-v1-draft',
        granted: !kycGranted
      });
      setKycGranted(!kycGranted);
      setMsg(kycGranted ? t('kyc.withdrawConsentBtn') : t('kyc.grantConsentBtn'));
    } catch {
      setErr('Unable to update consent');
    }
  };

  const handleRequestDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiClient.post(API_ENDPOINTS.AUTH.DELETION_REQUEST, { reason: deletionReason.trim() });
      setDeletionReason('');
      setMsg(t('kyc.requestDeletionBtn'));
    } catch {
      setErr('Deletion request failed');
    }
  };

  const activeNotice = language === 'am' ? notice?.notices.am : notice?.notices.en;

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-5 leading-relaxed">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t('kyc.privacyTitle')}</h1>
        <button
          type="button"
          onClick={() => logout()}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
        >
          {t('nav.logout')}
        </button>
      </div>

      {msg && <div role="status" className="p-3 rounded-lg bg-emerald-50 text-emerald-800 text-sm">{msg}</div>}
      {err && <div role="alert" className="p-3 rounded-lg bg-red-50 text-red-800 text-sm">{err}</div>}

      {activeNotice && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950 border border-amber-200 space-y-1">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">{activeNotice.draftBanner}</p>
          <p className="text-xs text-slate-700 dark:text-slate-200">{activeNotice.summary}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleExport}
          className="min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-semibold"
        >
          {t('kyc.exportDataBtn')}
        </button>

        <button
          type="button"
          onClick={handleToggleConsent}
          className="min-h-[44px] px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
        >
          {kycGranted ? t('kyc.withdrawConsentBtn') : t('kyc.grantConsentBtn')}
        </button>
      </div>

      <form onSubmit={handleRequestDeletion} className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
        <label htmlFor="del-reason" className="block text-sm font-medium">
          {t('kyc.deletionReasonLabel')}
        </label>
        <input
          id="del-reason"
          type="text"
          required
          value={deletionReason}
          onChange={(e) => setDeletionReason(e.target.value)}
          className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <button
          type="submit"
          className="min-h-[44px] px-4 py-2.5 rounded-lg bg-red-700 text-white text-sm font-semibold"
        >
          {t('kyc.requestDeletionBtn')}
        </button>
      </form>
    </div>
  );
}
