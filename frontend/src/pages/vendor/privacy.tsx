import React from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { VendorLayout } from '@/components/layouts/VendorLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';

const VendorPrivacyPanel = dynamic(
  () => import('@/features/vendors/components/VendorPrivacyPanel'),
  { ssr: false }
);

export default function VendorPrivacyPage() {
  return (
    <ProtectedRoute allowedRoles={['vendor', 'tourist', 'admin', 'super_admin']}>
      <VendorLayout>
        <Head>
          <title>Vendor Privacy | LTTMS</title>
        </Head>
        <VendorPrivacyPanel />
      </VendorLayout>
    </ProtectedRoute>
  );
}
