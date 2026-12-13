import React from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { useLanguage } from '@/contexts/LanguageContext'

export default function PrivacyNoticePage() {
  const { language } = useLanguage()
  const isAm = language === 'am'

  return (
    <PublicLayout>
      <Head>
        <title>{isAm ? 'የግላዊነት ማስታወቂያ' : 'Privacy Notice'} — LTTMS</title>
      </Head>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        <div className="space-y-2 border-b border-surface-border pb-4">
          <p className="text-xs font-bold uppercase tracking-wider text-eco">
            {isAm ? 'አዋጅ 1321/2024' : 'Ethiopian Proclamation 1321/2024'}
          </p>
          <h1 className="text-3xl font-extrabold font-heading text-text-primary">
            {isAm ? 'የግላዊነት ማስታወቂያ' : 'Privacy Notice'}
          </h1>
          <p className="text-sm text-text-secondary">
            {isAm
              ? 'ይህ ማስታወቂያ በባሕር ዳር የጣና ሐይቅ ኢኮ-ቱሪዝም መድረክ የግል መረጃን እንዴት እንደሚያስተዳድር ያብራራል።'
              : 'How the Lake Tana Eco-Tourism Marketplace (Bahir Dar Pilot) collects, uses, and protects your personal data.'}
          </p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '1. የምንሰበስበው መረጃ' : '1. Data We Collect'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'ለእንግዳ ቦታ ማስያዝ ስምዎን እና ኢሜይል ወይም ስልክ ቁጥርዎን ብቻ እንሰበስባለን። ለተመዘገቡ አካውንቶች ስም፣ ኢሜይል፣ ስልክ እና የቦታ ማስያዝ ታሪክ ይቀመጣል።'
              : 'For guest bookings we collect only your name and email address or phone number, plus trip date and group size. For registered accounts we store your account profile and booking history.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '2. ዓላማ እና ህጋዊ መሠረት' : '2. Purpose & Legal Basis'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'መረጃው የሚውለው ቦታ ማስያዝን ለማረጋገጥ፣ ከአቅራቢዎች ጋር ለማገናኘት እና ደረሰኝ ለመስጠት ብቻ ነው። የእርስዎን የግል መረጃ ለውጭ አገር ማስታወቂያ ወይም ትንታኔ አንሸጥም ወይም አናጋራም።'
              : 'Your details are processed strictly with your explicit consent to hold your reservation, issue receipts, and coordinate your tour with verified Bahir Dar operators. We do not send personal data to foreign analytics or advertising trackers.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '3. ክፍያዎች' : '3. Payment Processing'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'ክፍያዎች በኢትዮጵያ ፈቃድ ባለው የክፍያ አቅራቢ (ቻፓ / ቴሌብር / ሲቢኢ ብር) በኢትዮጵያ ብር ይፈጸማሉ።'
              : 'All payments are processed in Ethiopian Birr (ETB) by a licensed Ethiopian payment provider (Chapa, Telebirr, CBE Birr). We never store card PINs or mobile wallet credentials.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '4. መብቶችዎ' : '4. Your Rights'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'መረጃዎን ለማየት፣ ለማስተካከል ወይም እንዲሰረዝ ለመጠየቅ በ support@laketana-tourism.com ያግኙን።'
              : 'Under Proclamation 1321/2024, you may request access, correction, or deletion of your personal data at any time by contacting support@laketana-tourism.com.'}
          </p>
        </section>

        <div className="pt-4">
          <Link href="/" className="text-sm font-semibold text-lake hover:underline">
            ← {isAm ? 'ወደ መነሻ ገጽ ተመለስ' : 'Back to Home'}
          </Link>
        </div>
      </div>
    </PublicLayout>
  )
}
