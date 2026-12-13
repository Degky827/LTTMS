import React from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { useLanguage } from '@/contexts/LanguageContext'

export default function FaqPage() {
  const { language } = useLanguage()
  const isAm = language === 'am'

  const faqs = [
    {
      qEn: 'Do I need an account to book a tour or lodge?',
      qAm: 'ቦታ ለማስያዝ አካውንት መክፈት ያስፈልገኛል?',
      aEn: 'No. You can press "Book now" and choose "Continue as guest", enter your name and email or phone, and complete payment without creating an account.',
      aAm: 'አያስፈልግም። "አሁን ቦታ ይያዙ" የሚለውን ተጭነው "እንደ እንግዳ ይቀጥሉ" በመምረጥ ስም እና ኢሜይል ወይም ስልክ በማስገባት መክፈል ይችላሉ።',
    },
    {
      qEn: 'How do I view or cancel a guest booking?',
      qAm: 'የእንግዳ ቦታ ማስያዝን እንዴት ማየት ወይም መሰረዝ እችላለሁ?',
      aEn: 'Use the booking link shown after checkout or visit /booking/lookup with your booking reference code and email or phone number.',
      aAm: 'ከክፍያ በኋላ የሚታየውን አገናኝ ወይም /booking/lookup ገጽን በመጠቀም በቦታ ማስያዣ መለያ ቁጥርዎ ማየት እና መሰረዝ ይችላሉ።',
    },
    {
      qEn: 'How are vendors verified?',
      qAm: 'አቅራቢዎች እንዴት ይረጋገጣሉ?',
      aEn: 'Every operator submits their trade licence and regional tourism permit for review by our Bahir Dar team before receiving the Verified badge.',
      aAm: 'እያንዳንዱ አቅራቢ የተረጋገጠ ባጅ ከማግኘቱ በፊት የንግድ ፈቃድ እና የቱሪዝም ፈቃድ በባሕር ዳር ቡድናችን ይረጋገጣል።',
    },
    {
      qEn: 'What currency and payment methods are supported?',
      qAm: 'ክፍያ በምን ገንዘብ እና መንገድ ይፈጸማል?',
      aEn: 'All prices are in Ethiopian Birr (ETB) and payments are processed by a licensed Ethiopian payment provider (Telebirr, CBE Birr, Chapa, and supported cards).',
      aAm: 'ሁሉም ዋጋዎች በኢትዮጵያ ብር (ETB) ናቸው፤ ክፍያዎችም በኢትዮጵያ ፈቃድ ባለው አቅራቢ (ቴሌብር፣ ሲቢኢ ብር፣ ቻፓ) ይፈጸማሉ።',
    },
  ]

  return (
    <PublicLayout>
      <Head>
        <title>{isAm ? 'ተደጋጋሚ ጥያቄዎች' : 'Frequently Asked Questions'} — LTTMS</title>
      </Head>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
        <div className="space-y-2 border-b border-surface-border pb-4">
          <h1 className="text-3xl font-extrabold font-heading text-text-primary">
            {isAm ? 'ተደጋጋሚ ጥያቄዎች (FAQ)' : 'Frequently Asked Questions'}
          </h1>
          <p className="text-sm text-text-secondary">
            {isAm
              ? 'ስለ ጣና ሐይቅ ቦታ ማስያዝ፣ ክፍያ እና ኢኮ-ባጅ የተለመዱ ጥያቄዎች።'
              : 'Common questions about guest booking, vendor verification, and payments in Ethiopian Birr.'}
          </p>
        </div>

        <div className="space-y-4">
          {faqs.map((item, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-surface-border bg-white dark:bg-surface-card p-5 space-y-2"
            >
              <h2 className="text-base font-bold text-text-primary">
                {isAm ? item.qAm : item.qEn}
              </h2>
              <p className="text-sm text-text-secondary leading-relaxed">
                {isAm ? item.aAm : item.aEn}
              </p>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between pt-4 text-sm">
          <Link href="/" className="font-semibold text-lake hover:underline">
            ← {isAm ? 'ወደ መነሻ ገጽ' : 'Back to Home'}
          </Link>
          <Link href="/contact" className="font-semibold text-lake hover:underline">
            {isAm ? 'ያግኙን' : 'Contact Support'} →
          </Link>
        </div>
      </div>
    </PublicLayout>
  )
}
