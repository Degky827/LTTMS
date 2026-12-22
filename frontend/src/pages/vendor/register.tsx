import React from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { PublicLayout } from '@/components/layouts/PublicLayout';

const VendorRegisterKycFlow = dynamic(
  () => import('@/features/vendors/components/VendorRegisterKycFlow'),
  { ssr: false }
);

export default function VendorRegisterPage() {
  return (
    <PublicLayout>
      <Head>
        <title>Vendor Registration | LTTMS</title>
      </Head>
      <main className="min-h-[calc(100vh-64px)] flex items-center justify-center py-4 px-3 sm:px-4">
        <VendorRegisterKycFlow />
      </main>
    </PublicLayout>
  );
}
