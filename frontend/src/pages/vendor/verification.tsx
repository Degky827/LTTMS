import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { VendorLayout } from '@/components/layouts/VendorLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { apiClient } from '@/lib/api/client';

const VendorKycOnboardingWizard = dynamic(
  () => import('@/features/vendors/components/VendorKycOnboardingWizard'),
  { ssr: false }
);

export default function VendorVerificationPage() {
  const [appData, setAppData] = useState<any>(null);

  useEffect(() => {
    apiClient
      .get<{ success: boolean; data: any }>('/vendors/me/application')
      .then((res) => {
        if (res?.success && res.data) setAppData(res.data);
      })
      .catch(() => {});
  }, []);

  return (
    <ProtectedRoute allowedRoles={['vendor', 'tourist', 'admin']}>
      <VendorLayout>
        <Head>
          <title>KYC Verification | LTTMS</title>
        </Head>
        <div className="space-y-6">
          {appData && (
            <Card className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-lake-deep">Submitted Permits &amp; Vendor Type</h2>
                  <p className="text-xs text-text-muted">
                    Type: <span className="font-mono uppercase">{appData.vendorType || 'general'}</span>
                  </p>
                </div>
                <Badge variant={appData.kycStatus === 'approved' ? 'success' : 'warning'}>
                  {appData.kycStatus || 'pending'}
                </Badge>
              </div>
              {Array.isArray(appData.permits) && appData.permits.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {appData.permits.map((p: any) => (
                    <div key={p.permitId} className="p-3 rounded-lg border border-border bg-surface-elevated flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-lake-deep uppercase">
                          {String(p.permitType || '').replace(/_/g, ' ')}
                        </p>
                        <p className="text-[11px] text-text-muted font-mono">
                          #{p.permitNumber || 'N/A'}
                          {p.expiresAt ? ` • Exp: ${new Date(p.expiresAt).toLocaleDateString()}` : ''}
                        </p>
                        {p.rejectReason && <p className="text-[11px] text-red-600">{p.rejectReason}</p>}
                      </div>
                      <Badge variant={p.status === 'approved' ? 'success' : p.status === 'rejected' ? 'danger' : 'warning'}>
                        {p.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-text-muted">No permits submitted yet.</p>
              )}
            </Card>
          )}
          <VendorKycOnboardingWizard />
        </div>
      </VendorLayout>
    </ProtectedRoute>
  );
}
