import React from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { useLanguage } from '@/contexts/LanguageContext'

export default function TermsPage() {
  const { language } = useLanguage()
  const isAm = language === 'am'

  return (
    <PublicLayout>
      <Head>
        <title>{isAm ? 'የአገልግሎት ውሎች' : 'Terms of Service'} — LTTMS</title>
      </Head>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        <div className="space-y-2 border-b border-surface-border pb-4">
          <h1 className="text-3xl font-extrabold font-heading text-text-primary">
            {isAm ? 'የአገልግሎት ውሎች' : 'Terms of Service'}
          </h1>
          <p className="text-sm text-text-secondary">
            {isAm
              ? 'የባሕር ዳር የጣና ሐይቅ ኢኮ-ቱሪዝም የሙከራ መድረክ የቦታ ማስያዝ እና የመሰረዝ ደንቦች።'
              : 'Booking, payment, and cancellation terms for the Bahir Dar Lake Tana Eco-Tourism pilot marketplace.'}
          </p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '1. ቦታ ማስያዝ እና የ15 ደቂቃ ጊዜያዊ መያዣ' : '1. Reservations & 15-Minute Slot Hold'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'ቦታ ሲያስይዙ መቀመጫው ለ15 ደቂቃ በጊዜያዊነት ይያዝልዎታል። ክፍያው ካልተጠናቀቀ መያዣው በራስ-ሰር ይለቀቃል።'
              : 'Creating a reservation places a temporary 15-minute capacity hold so another traveler cannot book the same spots while you complete payment.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '2. ዋጋ እና ክፍያ' : '2. Pricing & Payments in ETB'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'ሁሉም ዋጋዎች በኢትዮጵያ ብር (ETB) የተገለጹ ናቸው። ክፍያዎች በኢትዮጵያ ፈቃድ ባለው የክፍያ አቅራቢ ይከናወናሉ።'
              : 'All listed prices are in Ethiopian Birr (ETB). Payments are processed by a licensed Ethiopian payment provider, and an official receipt is issued for every paid booking.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-text-primary">
            {isAm ? '3. መሰረዝ እና ገንዘብ መመለስ' : '3. Cancellation & Refunds'}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {isAm
              ? 'የእያንዳንዱ አገልግሎት የመሰረዝ ደንብ በአገልግሎቱ ዝርዝር ገጽ ላይ ይታያል። የእንግዳ ቦታ ማስያዝን በ /booking/lookup ገጽ መሰረዝ ይቻላል።'
              : 'Each service displays its cancellation window before checkout. Guests may view or cancel an active booking at any time using their booking reference link or at /booking/lookup.'}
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
