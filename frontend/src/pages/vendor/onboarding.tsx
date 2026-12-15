import React from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { VendorLayout } from '@/components/layouts/VendorLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';

const VendorKycOnboardingWizard = dynamic(
  () => import('@/features/vendors/components/VendorKycOnboardingWizard'),
  { ssr: false }
);

export default function VendorOnboardingPage() {
  return (
    <ProtectedRoute allowedRoles={['vendor', 'tourist', 'admin', 'super_admin']}>
      <VendorLayout>
        <Head>
          <title>Vendor KYC Onboarding | LTTMS</title>
        </Head>
        <VendorKycOnboardingWizard />
      </VendorLayout>
    </ProtectedRoute>
  );
}
