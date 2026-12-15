import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { kycOfflineStore, QueuedUploadItem } from '@/lib/offline/kycStore';
import { DocumentUiState, resolveDocumentUiState } from '@/lib/vendor/kycHelpers';

const EthiopianDateInput = dynamic(
  () => import('@/components/shared/EthiopianDateInput'),
  { ssr: false }
);

type WizardStep = 'profile' | 'documents' | 'telegram' | 'status';

interface CategoryRequirement {
  id: string;
  documentType: string;
  labelEn: string;
  labelAm: string;
  isRequired: boolean;
  requiresExpiry: boolean;
  isProvisional: boolean;
}

interface ServerVendorDoc {
  id: string;
  documentType: string;
  version: number;
  status: string;
  maskedNumber?: string | null;
  expiryDateEt?: string | null;
  rejectionReason?: string | null;
}

interface ServerVendor {
  id: string;
  businessName: string;
  businessNameAm?: string | null;
  businessType: string;
  location: string;
  verificationStatus: string;
  rejectionReason?: string | null;
  suspendedReason?: string | null;
  documents?: ServerVendorDoc[];
}

export default function VendorKycOnboardingWizard() {
  const { user, logout } = useAuth();
  const { language, t } = useLanguage();
  const userId = user?.id || '';

  const [step, setStep] = useState<WizardStep>('profile');
  const [vendor, setVendor] = useState<ServerVendor | null>(null);
  const [requirements, setRequirements] = useState<CategoryRequirement[]>([]);
  const [queueItems, setQueueItems] = useState<QueuedUploadItem[]>([]);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [conflict409, setConflict409] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [tinError, setTinError] = useState('');
  const [loading, setLoading] = useState(false);

  // Profile fields (no autocomplete on sensitive tax/ID fields)
  const [businessName, setBusinessName] = useState('');
  const [businessNameAm, setBusinessNameAm] = useState('');
  const [businessType, setBusinessType] = useState('boat_tour');
  const [location, setLocation] = useState('');
  const [tin, setTin] = useState('');
  const [ownerIdType, setOwnerIdType] = useState('kebele_id');
  const [ownerIdLast4, setOwnerIdLast4] = useState('');

  // Upload form state
  const [selectedDocType, setSelectedDocType] = useState('trade_licence');
  const [docNumber, setDocNumber] = useState('');
  const [issuingAuthority, setIssuingAuthority] = useState('');
  const [expiryEt, setExpiryEt] = useState({ year: 2020, month: 1, day: 1 });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressionNote, setCompressionNote] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [pendingFile, setPendingFile] = useState<{ blob: Blob; fileName: string; mimeType: string } | null>(null);

  // Telegram linking
  const [telegramCode, setTelegramCode] = useState<string | null>(null);

  const vStatus = String(vendor?.verificationStatus || 'draft').toLowerCase();
  const isReadOnlyLocked = vStatus === 'submitted' || vStatus === 'under_review';

  const loadRequirements = useCallback(async (slug: string) => {
    try {
      const res = await apiClient.get<{
        success: boolean;
        data: Array<{ slug: string; documentRequirements?: CategoryRequirement[] }>;
      }>(API_ENDPOINTS.VENDORS.CATEGORY_REQUIREMENTS);
      if (Array.isArray(res?.data)) {
        const matched = res.data.find((c) => c.slug === slug) || res.data[0];
        const docs = matched?.documentRequirements || [];
        setRequirements(docs);
        if (docs[0]?.documentType) {
          setSelectedDocType((prev) => (docs.some((d) => d.documentType === prev) ? prev : docs[0].documentType));
        }
      }
    } catch {
      // Offline or unavailable; keep existing requirements
    }
  }, []);

  const loadServerVendor = useCallback(async () => {
    try {
      const res = await apiClient.get<{
        success: boolean;
        data: { vendor?: ServerVendor | null; documents?: ServerVendorDoc[] } | ServerVendor;
      }>(API_ENDPOINTS.VENDORS.KYC_ME);
      const raw = res?.data as { vendor?: ServerVendor | null; documents?: ServerVendorDoc[] } | ServerVendor | undefined;
      const v = raw && 'vendor' in raw ? raw.vendor : (raw as ServerVendor | undefined);
      const docs = raw && 'documents' in raw && Array.isArray(raw.documents) ? raw.documents : v?.documents;
      if (v) {
        setVendor({ ...v, documents: docs });
        if (v.businessName) setBusinessName((prev) => prev || v.businessName);
        if (v.businessNameAm) setBusinessNameAm((prev) => prev || v.businessNameAm || '');
        if (v.businessType) setBusinessType(v.businessType);
        if (v.location) setLocation((prev) => prev || v.location);
      }
    } catch {
      // No vendor profile yet or offline
    }
  }, []);

  const refreshQueue = useCallback(async () => {
    if (!userId) return;
    const items = await kycOfflineStore.backend.getQueueItemsByUser(userId);
    setQueueItems(items);
  }, [userId]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    kycOfflineStore.loadDraft(userId).then((draft) => {
      if (draft?.data) {
        const d = draft.data as Record<string, string>;
        if (d.step && ['profile', 'documents', 'telegram', 'status'].includes(d.step)) {
          setStep(d.step as WizardStep);
        }
        if (d.businessName) setBusinessName(d.businessName);
        if (d.businessNameAm) setBusinessNameAm(d.businessNameAm);
        if (d.businessType) setBusinessType(d.businessType);
        if (d.location) setLocation(d.location);
        if (d.ownerIdType) setOwnerIdType(d.ownerIdType);
        if (draft.lastSyncedAt) setLastSyncedAt(draft.lastSyncedAt);
      }
    });
    loadServerVendor();
    refreshQueue();
  }, [userId, loadServerVendor, refreshQueue]);

  useEffect(() => {
    loadRequirements(businessType);
  }, [businessType, loadRequirements]);

  const persistLocalDraft = useCallback(
    async (nextStep?: WizardStep) => {
      if (!userId) return;
      await kycOfflineStore.saveDraft(userId, {
        step: nextStep || step,
        businessName,
        businessNameAm,
        businessType,
        location,
        ownerIdType
      });
    },
    [userId, step, businessName, businessNameAm, businessType, location, ownerIdType]
  );

  const handleSaveAndSyncDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || isReadOnlyLocked) return;
    setErrorBanner('');
    setStatusBanner('');
    setConflict409(false);
    setLoading(true);
    try {
      await persistLocalDraft();
      const result = await kycOfflineStore.syncDraftWithServer(userId, async () => {
        try {
          const res = await apiClient.put<{ success: boolean; data: ServerVendor }>(
            API_ENDPOINTS.VENDORS.KYC_DRAFT,
            {
              businessName: businessName.trim(),
              businessNameAm: businessNameAm.trim() || undefined,
              businessType,
              location: location.trim(),
              tinNumber: tin.trim() || undefined,
              ownerIdType,
              ownerIdLast4: ownerIdLast4.trim() || undefined
            }
          );
          setVendor(res.data);
          return { status: 200, data: res.data };
        } catch (err: unknown) {
          const apiErr = err as { status?: number; message?: string };
          return { status: apiErr?.status || 500, data: apiErr };
        }
      });

      if (result.status === 'conflict') {
        setConflict409(true);
        await loadServerVendor();
      } else if (result.status === 'synced') {
        setLastSyncedAt(Date.now());
        setStatusBanner(t('kyc.lastSynced'));
      } else {
        setErrorBanner(t('kyc.offlineMode'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async () => {
    setLoading(true);
    setErrorBanner('');
    try {
      await apiClient.post(API_ENDPOINTS.VENDORS.KYC_WITHDRAW, {});
      await loadServerVendor();
      setStatusBanner(t('kyc.withdrawBtn'));
    } catch (err: unknown) {
      const apiErr = err as { message?: string };
      setErrorBanner(apiErr?.message || 'Error');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorBanner('');
    setCompressionNote('');
    if (file.type === 'application/pdf') {
      setPendingFile({ blob: file, fileName: file.name, mimeType: 'application/pdf' });
      setPreviewUrl(null);
      return;
    }
    setCompressionNote(t('kyc.compressingImage'));
    try {
      const { compressImageForUpload } = await import('@/lib/offline/imageCompress');
      const compressed = await compressImageForUpload(file);
      setPendingFile({
        blob: compressed.blob,
        fileName: file.name.replace(/\.[^.]+$/, '.jpg'),
        mimeType: 'image/jpeg'
      });
      setPreviewUrl(compressed.previewUrl);
      setCompressionNote(
        compressed.aboveTarget
          ? t('kyc.compressionTooLargeWarning')
          : `${Math.round(compressed.sizeBytes / 1024)} KB`
      );
    } catch {
      setCompressionNote('');
      setErrorBanner(t('kyc.compressionFailed'));
    }
  };

  const uploadSingleItem = async (item: QueuedUploadItem) => {
    const form = new FormData();
    form.append('documentType', item.documentType);
    form.append('document', item.blob, item.fileName);
    if (item.metadata?.documentNumber) form.append('documentNumber', String(item.metadata.documentNumber));
    if (item.metadata?.issuingAuthority) form.append('issuingAuthority', String(item.metadata.issuingAuthority));
    if (item.metadata?.expiryDateEt) form.append('expiryDateEt', String(item.metadata.expiryDateEt));

    try {
      setUploadProgress(25);
      const res = await apiClient.post<{ success: boolean }>(API_ENDPOINTS.VENDORS.KYC_DOCUMENTS, form, {
        headers: {
          'Content-Type': 'multipart/form-data',
          'Idempotency-Key': item.idempotencyKey
        },
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      });
      setUploadProgress(100);
      return { ok: Boolean(res?.success), status: 200, data: res };
    } catch (err: unknown) {
      const apiErr = err as { status?: number };
      return { ok: false, status: apiErr?.status || 0 };
    } finally {
      setTimeout(() => setUploadProgress(null), 600);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !pendingFile) return;
    setErrorBanner('');
    setStatusBanner('');
    setLoading(true);
    try {
      const etFormatted = `${String(expiryEt.year).padStart(4, '0')}-${String(expiryEt.month).padStart(2, '0')}-${String(expiryEt.day).padStart(2, '0')}`;
      await kycOfflineStore.enqueueUpload(userId, {
        documentType: selectedDocType,
        fileName: pendingFile.fileName,
        mimeType: pendingFile.mimeType,
        blob: pendingFile.blob,
        metadata: {
          documentNumber: docNumber.trim() || undefined,
          issuingAuthority: issuingAuthority.trim() || undefined,
          expiryDateEt: etFormatted
        }
      });
      const res = await kycOfflineStore.processUploadQueue(userId, uploadSingleItem);
      await refreshQueue();
      if (res.uploaded.length > 0) {
        setPendingFile(null);
        setPreviewUrl(null);
        setDocNumber('');
        setStatusBanner(t('kyc.uploadSucceeded'));
        await loadServerVendor();
      } else if (res.failed.length > 0) {
        setErrorBanner(t('kyc.uploadRetrying'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRetryQueue = async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await kycOfflineStore.processUploadQueue(userId, uploadSingleItem);
      await refreshQueue();
      if (res.uploaded.length > 0) {
        setStatusBanner(t('kyc.uploadSucceeded'));
        await loadServerVendor();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateTelegramCode = async () => {
    setLoading(true);
    setErrorBanner('');
    try {
      const res = await apiClient.post<{ success: boolean; data: { code: string } }>(
        API_ENDPOINTS.AUTH.TELEGRAM_LINK_CODE,
        {}
      );
      if (res?.data?.code) setTelegramCode(res.data.code);
    } catch (err: unknown) {
      const apiErr = err as { message?: string };
      setErrorBanner(apiErr?.message || 'Unable to generate Telegram code');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitApplication = async () => {
    if (!userId) return;
    const cleanTin = tin.trim();
    if (!/^\d{10}$/.test(cleanTin)) {
      const msg = 'A valid 10-digit TIN is required before submitting';
      setTinError(msg);
      setErrorBanner(msg);
      setStep('profile');
      setTimeout(() => document.getElementById('kyc-tin')?.focus(), 50);
      return;
    }

    setLoading(true);
    setErrorBanner('');
    setTinError('');
    try {
      if (businessName.trim() && location.trim()) {
        await apiClient.put<{ success: boolean; data: ServerVendor }>(
          API_ENDPOINTS.VENDORS.KYC_DRAFT,
          {
            businessName: businessName.trim(),
            businessNameAm: businessNameAm.trim() || undefined,
            businessType,
            location: location.trim(),
            tinNumber: cleanTin,
            ownerIdType,
            ownerIdLast4: ownerIdLast4.trim() || undefined
          }
        );
      }

      const submitRes = await apiClient.post<{ success: boolean; data?: ServerVendor }>(API_ENDPOINTS.VENDORS.KYC_SUBMIT, {});
      if (submitRes?.data) {
        setVendor((prev) => ({ ...(prev || {}), ...submitRes.data! }));
      }
      await kycOfflineStore.clearDraftsOnSubmit(userId);
      await loadServerVendor();
      setStatusBanner(t('kyc.submitApplicationBtn'));
    } catch (err: unknown) {
      const apiErr = err as { message?: string; response?: { data?: { message?: string } } };
      const msg = apiErr?.response?.data?.message || apiErr?.message || 'Submission check failed';
      setErrorBanner(msg);
      if (/tin/i.test(msg)) {
        setTinError(msg);
        setStep('profile');
        setTimeout(() => document.getElementById('kyc-tin')?.focus(), 50);
      }
    } finally {
      setLoading(false);
    }
  };

  const docStateMap = useMemo(() => {
    const map = new Map<string, { state: DocumentUiState; doc?: ServerVendorDoc; queue?: QueuedUploadItem }>();
    for (const req of requirements) {
      const doc = vendor?.documents?.find((d) => d.documentType === req.documentType);
      const q = queueItems.find((i) => i.documentType === req.documentType);
      map.set(req.documentType, {
        state: resolveDocumentUiState(doc, q),
        doc,
        queue: q
      });
    }
    return map;
  }, [requirements, vendor?.documents, queueItems]);

  const goStep = async (next: WizardStep) => {
    setStep(next);
    await persistLocalDraft(next);
  };

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-5 leading-relaxed">
      {/* Header & Sync Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t('kyc.stepProfile')}</h1>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {isOffline
              ? t('kyc.offlineMode')
              : `${t('kyc.lastSynced')}: ${lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : '—'}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/vendor/privacy"
            className="min-h-[44px] inline-flex items-center px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            {t('kyc.privacyTitle')}
          </Link>
          <button
            type="button"
            onClick={() => logout()}
            className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            {t('nav.logout')}
          </button>
        </div>
      </div>

      {/* Explicit sensitive-fields-on-phone notice */}
      <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-xs text-slate-700 dark:text-slate-200">
        {t('kyc.draftStoredOnPhoneNotice')}
      </div>

      {conflict409 && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950 border border-amber-300 text-sm text-amber-900 dark:text-amber-100">
          {t('kyc.syncConflict409')}
        </div>
      )}
      {errorBanner && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950 text-sm text-red-800 dark:text-red-200">
          {errorBanner}
        </div>
      )}
      {statusBanner && (
        <div role="status" className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-sm text-emerald-800 dark:text-emerald-200">
          {statusBanner}
        </div>
      )}

      {isReadOnlyLocked && (
        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950 border border-blue-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-blue-900 dark:text-blue-100">{t('kyc.readOnlyLockedBanner')}</span>
          <button
            type="button"
            onClick={handleWithdraw}
            disabled={loading}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium"
          >
            {t('kyc.withdrawBtn')}
          </button>
        </div>
      )}

      {/* Wizard Step Navigation */}
      <nav aria-label="Onboarding steps" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(['profile', 'documents', 'telegram', 'status'] as WizardStep[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => goStep(s)}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold border focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
              step === s
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
            }`}
          >
            {s === 'profile'
              ? t('kyc.stepProfile')
              : s === 'documents'
              ? t('kyc.stepDocuments')
              : s === 'telegram'
              ? t('kyc.stepTelegram')
              : t('kyc.stepStatus')}
          </button>
        ))}
      </nav>

      {/* Step 1: Profile */}
      {step === 'profile' && (
        <form onSubmit={handleSaveAndSyncDraft} className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
          <div>
            <label htmlFor="kyc-biz-en" className="block text-sm font-medium mb-1">
              {t('kyc.businessNameEnLabel')}
            </label>
            <input
              id="kyc-biz-en"
              type="text"
              required
              disabled={isReadOnlyLocked}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="kyc-biz-am" className="block text-sm font-medium mb-1">
              {t('kyc.businessNameAmLabel')}
            </label>
            <input
              id="kyc-biz-am"
              type="text"
              disabled={isReadOnlyLocked}
              value={businessNameAm}
              onChange={(e) => setBusinessNameAm(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="kyc-category" className="block text-sm font-medium mb-1">
                {t('kyc.categoryLabel')}
              </label>
              <select
                id="kyc-category"
                disabled={isReadOnlyLocked}
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="boat_tour">Boat Tour</option>
                <option value="eco_lodge">Eco-Lodge</option>
                <option value="monastery_cultural">Monastery / Cultural Visit</option>
                <option value="nature_bird_walk">Nature / Bird Walk</option>
              </select>
            </div>

            <div>
              <label htmlFor="kyc-location" className="block text-sm font-medium mb-1">
                {t('kyc.locationLabel')}
              </label>
              <input
                id="kyc-location"
                type="text"
                required
                disabled={isReadOnlyLocked}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="kyc-tin" className="block text-sm font-medium mb-1">
                {t('kyc.tinLabel')}
              </label>
              <input
                id="kyc-tin"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                disabled={isReadOnlyLocked}
                value={tin}
                onChange={(e) => {
                  const next = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setTin(next);
                  if (tinError && /^\d{10}$/.test(next)) {
                    setTinError('');
                  }
                }}
                aria-invalid={Boolean(tinError)}
                className={`w-full min-h-[44px] px-3 py-2 rounded-lg border bg-white dark:bg-slate-950 ${
                  tinError
                    ? 'border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              {tinError ? (
                <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                  {tinError}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500">
                  {tin.length}/10 digits
                </p>
              )}
            </div>

            <div>
              <label htmlFor="kyc-id-type" className="block text-sm font-medium mb-1">
                {t('kyc.ownerIdTypeLabel')}
              </label>
              <select
                id="kyc-id-type"
                disabled={isReadOnlyLocked}
                value={ownerIdType}
                onChange={(e) => setOwnerIdType(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="kebele_id">Kebele ID</option>
                <option value="fayda_id">Fayda National ID</option>
                <option value="passport">Passport</option>
              </select>
            </div>

            <div>
              <label htmlFor="kyc-id-last4" className="block text-sm font-medium mb-1">
                {t('kyc.ownerIdLast4Label')}
              </label>
              <input
                id="kyc-id-last4"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                disabled={isReadOnlyLocked}
                value={ownerIdLast4}
                onChange={(e) => setOwnerIdLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={loading || isReadOnlyLocked}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-emerald-700 text-white font-semibold disabled:opacity-50"
            >
              {t('kyc.syncDraftBtn')}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!isReadOnlyLocked) {
                  const cleanTin = tin.trim();
                  if (!/^\d{10}$/.test(cleanTin)) {
                    setTinError('A valid 10-digit TIN is required');
                    document.getElementById('kyc-tin')?.focus();
                    return;
                  }
                  setTinError('');
                  if (!isOffline && businessName.trim() && location.trim()) {
                    try {
                      const res = await apiClient.put<{ success: boolean; data: ServerVendor }>(
                        API_ENDPOINTS.VENDORS.KYC_DRAFT,
                        {
                          businessName: businessName.trim(),
                          businessNameAm: businessNameAm.trim() || undefined,
                          businessType,
                          location: location.trim(),
                          tinNumber: cleanTin,
                          ownerIdType,
                          ownerIdLast4: ownerIdLast4.trim() || undefined
                        }
                      );
                      if (res?.data) {
                        setVendor(res.data);
                        setLastSyncedAt(Date.now());
                      }
                    } catch (err: unknown) {
                      const apiErr = err as { status?: number; message?: string; response?: { status?: number; data?: { message?: string } } };
                      const status = apiErr?.status || apiErr?.response?.status;
                      const msg = apiErr?.response?.data?.message || apiErr?.message;
                      if (status && status < 500 && msg) {
                        setErrorBanner(msg);
                        return;
                      }
                      // allow offline/local progression if server sync fails transiently
                    }
                  }
                }
                await goStep('documents');
              }}
              className="min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
            >
              {t('kyc.stepDocuments')} →
            </button>
          </div>
        </form>
      )}

      {/* Step 2: Documents */}
      {step === 'documents' && (
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="space-y-2">
            {requirements.map((req) => {
              const info = docStateMap.get(req.documentType);
              const state = info?.state || 'not_uploaded';
              const serverDoc = info?.doc;
              const badgeClass =
                state === 'uploaded'
                  ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                  : state === 'needs_reupload'
                  ? 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'
                  : state === 'uploading' || state === 'queued'
                  ? 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200'
                  : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200';
              return (
                <div
                  key={req.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">
                        {language === 'am' ? req.labelAm : req.labelEn}
                      </span>
                      {req.isProvisional && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                          {t('kyc.provisionalMatrixBadge')}
                        </span>
                      )}
                    </div>
                    {serverDoc?.maskedNumber && (
                      <p className="text-xs text-slate-500 font-mono">{serverDoc.maskedNumber}</p>
                    )}
                    {serverDoc?.expiryDateEt && (
                      <p className="text-xs text-slate-500">EC: {serverDoc.expiryDateEt}</p>
                    )}
                    {state === 'needs_reupload' && serverDoc?.rejectionReason && (
                      <p className="text-xs text-red-700 dark:text-red-300 mt-1">
                        {serverDoc.rejectionReason}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badgeClass}`}>
                      {state === 'uploading'
                        ? t('kyc.stateUploading')
                        : state === 'queued'
                        ? t('kyc.stateQueued')
                        : state === 'needs_reupload'
                        ? t('kyc.stateNeedsReupload')
                        : state === 'uploaded'
                        ? `${t('kyc.stateUploaded')}${serverDoc?.version ? ` (v${serverDoc.version})` : ''}`
                        : t('kyc.stateNotUploaded')}
                    </span>
                    {!isReadOnlyLocked && state !== 'uploaded' && (
                      <button
                        type="button"
                        onClick={() => setSelectedDocType(req.documentType)}
                        className="min-h-[36px] px-3 py-1 rounded-lg border border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-semibold hover:bg-emerald-50"
                      >
                        {t('kyc.selectToUploadBtn')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {queueItems.length > 0 && (
            <button
              type="button"
              onClick={handleRetryQueue}
              disabled={loading}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-medium"
            >
              {t('kyc.uploadFailed')} ({queueItems.length})
            </button>
          )}

          <form onSubmit={handleUploadDocument} className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor="doc-type" className="block text-sm font-medium mb-1">
                Document Type
              </label>
              <select
                id="doc-type"
                disabled={isReadOnlyLocked}
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {(requirements.length > 0
                  ? requirements
                  : [{ documentType: 'trade_licence', labelEn: 'Trade Licence', labelAm: 'የንግድ ፈቃድ' }]
                ).map((r) => (
                  <option key={r.documentType} value={r.documentType}>
                    {language === 'am' ? r.labelAm : r.labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="doc-num" className="block text-sm font-medium mb-1">
                  {t('kyc.docNumberLabel')}
                </label>
                <input
                  id="doc-num"
                  type="text"
                  autoComplete="off"
                  disabled={isReadOnlyLocked}
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="doc-auth" className="block text-sm font-medium mb-1">
                  {t('kyc.issuingAuthorityLabel')}
                </label>
                <input
                  id="doc-auth"
                  type="text"
                  disabled={isReadOnlyLocked}
                  value={issuingAuthority}
                  onChange={(e) => setIssuingAuthority(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <EthiopianDateInput
              idPrefix="doc-expiry"
              year={expiryEt.year}
              month={expiryEt.month}
              day={expiryEt.day}
              onChange={(_val, raw) => setExpiryEt(raw)}
            />

            <div>
              <label htmlFor="doc-file" className="block text-sm font-medium mb-1">
                {t('kyc.cameraCaptureLabel')}
              </label>
              <input
                id="doc-file"
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                capture="environment"
                disabled={isReadOnlyLocked}
                onChange={handleSelectFile}
                className="w-full min-h-[44px] text-sm"
              />
              {compressionNote && <p className="text-xs text-slate-600 mt-1">{compressionNote}</p>}
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt="Document preview"
                  className="mt-2 max-h-40 rounded-lg border border-slate-300 object-contain"
                />
              )}
              {uploadProgress !== null && (
                <div className="mt-2 w-full bg-slate-200 rounded-full h-2.5">
                  <div
                    className="bg-emerald-600 h-2.5 rounded-full transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || isReadOnlyLocked || !pendingFile}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-emerald-700 text-white font-semibold disabled:opacity-50"
            >
              {t('kyc.stepDocuments')} ↑
            </button>
          </form>
        </div>
      )}

      {/* Step 3: Telegram Linking */}
      {step === 'telegram' && (
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-lg font-semibold">{t('kyc.telegramTitle')}</h2>
          <button
            type="button"
            onClick={handleGenerateTelegramCode}
            disabled={loading}
            className="min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-700 text-white font-semibold"
          >
            {t('kyc.telegramGenerateBtn')}
          </button>
          {telegramCode && (
            <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono text-sm">
              {t('kyc.telegramInstruction').replace('{code}', telegramCode)}
            </div>
          )}
        </div>
      )}

      {/* Step 4: Status & Submit */}
      {step === 'status' && (
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">{t('kyc.stepStatus')}</span>
            <span className="px-3 py-1 rounded-full text-xs font-bold uppercase bg-emerald-100 text-emerald-900">
              {vStatus}
            </span>
          </div>

          {(vendor?.rejectionReason || vendor?.suspendedReason) && (
            <div className="p-3 rounded-lg bg-red-50 text-red-900 text-sm">
              {vendor.rejectionReason || vendor.suspendedReason}
            </div>
          )}

          {['draft', 'needs_info', 'rejected'].includes(vStatus) && (
            <button
              type="button"
              onClick={handleSubmitApplication}
              disabled={loading}
              className="w-full min-h-[44px] px-5 py-2.5 rounded-lg bg-emerald-700 text-white font-semibold disabled:opacity-50"
            >
              {t('kyc.submitApplicationBtn')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
