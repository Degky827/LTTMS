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
      <main className="py-8 px-4">
        <VendorRegisterKycFlow />
      </main>
    </PublicLayout>
  );
}
