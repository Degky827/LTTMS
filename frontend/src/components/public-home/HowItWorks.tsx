import React from 'react'
import { useLanguage } from '@/contexts/LanguageContext'

export const HowItWorks: React.FC = () => {
  const { language } = useLanguage()

  const steps = [
    {
      num: '01',
      titleEn: 'Search',
      titleAm: 'ይፈልጉ',
      descEn: 'Filter verified eco-lodges, boat tours, and cultural visits by destination, date, and group size.',
      descAm: 'የተረጋገጡ ኢኮ-ሎጆችን፣ የጀልባ ጉዞዎችን እና ባህላዊ ጉብኝቶችን በመዳረሻ እና በቀን ይፈልጉ።',
      icon: (
        <svg className="w-6 h-6 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
      ),
    },
    {
      num: '02',
      titleEn: 'Choose date',
      titleAm: 'ቀን ይምረጡ',
      descEn: 'Pick an open date and group size. Your seats are held for 15 minutes while you check out.',
      descAm: 'ክፍት ቀን እና የሰው ብዛት ይምረጡ። ክፍያ እስኪፈጽሙ ድረስ ቦታው ለ15 ደቂቃ ይያዝልዎታል።',
      icon: (
        <svg className="w-6 h-6 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      num: '03',
      titleEn: 'Pay securely',
      titleAm: 'በአስተማማኝ ይክፈሉ',
      descEn: 'Pay in Ethiopian Birr (ETB) as a guest or signed-in traveler via Telebirr, CBE Birr, Chapa, or cards.',
      descAm: 'በቴሌብር፣ ሲቢኢ ብር፣ ቻፓ ወይም ካርድ በኢትዮጵያ ብር በአስተማማኝ ሁኔታ ይክፈሉ።',
      icon: (
        <svg className="w-6 h-6 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
        </svg>
      ),
    },
    {
      num: '04',
      titleEn: 'Get confirmation',
      titleAm: 'ማረጋገጫ ያግኙ',
      descEn: 'Receive your booking reference code, official ETB receipt, and a direct link to view or cancel.',
      descAm: 'የቦታ ማስያዣ መለያ ቁጥርዎን፣ ደረሰኝዎን እና የማስተዳደሪያ አገናኝ ወዲያውኑ ያግኙ።',
      icon: (
        <svg className="w-6 h-6 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ]

  return (
    <section className="py-20 bg-surface-muted dark:bg-surface-dark/50 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-16">
          <span className="text-primary-700 dark:text-primary-400 text-xs font-bold uppercase tracking-widest block mb-2">
            {language === 'am' ? 'ቀላል አሰራር' : 'Simple 4-Step Journey'}
          </span>
          <h2 className="text-2xl sm:text-4xl font-extrabold font-heading text-text-primary">
            {language === 'am'
              ? 'ኤልቲቲኤምኤስ እንዴት ይሰራል?'
              : 'How LTTMS Works'}
          </h2>
          <p className="mt-2 text-sm text-text-secondary">
            {language === 'am'
              ? 'ከመፈለግ ጀምሮ በሐይቁ ላይ እስከመንሸራሸር ድረስ ፈጣን እና አስተማማኝ አሰራር።'
              : 'From discovering excursions to boarding your boat in Bahir Dar, booking your journey is seamless.'}
          </p>
        </div>

        {/* Steps Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 relative">
          {steps.map((step, idx) => (
            <div
              key={step.num}
              className="bg-surface dark:bg-surface-dark border border-surface-border rounded-2xl p-6 relative flex flex-col justify-between hover:shadow-xl hover:-translate-y-1 transition-all"
            >
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="w-12 h-12 rounded-xl bg-primary-50 dark:bg-primary-950/80 border border-primary-200 dark:border-primary-800 flex items-center justify-center">
                    {step.icon}
                  </div>
                  <span className="text-2xl font-extrabold font-heading text-gold-500/80 select-none">
                    {step.num}
                  </span>
                </div>

                <h3 className="text-base font-bold font-heading text-text-primary mb-2">
                  {language === 'am' ? step.titleAm : step.titleEn}
                </h3>

                <p className="text-xs text-text-secondary leading-relaxed font-normal">
                  {language === 'am' ? step.descAm : step.descEn}
                </p>
              </div>

              {idx < steps.length - 1 && (
                <div className="hidden lg:block absolute -right-3 top-1/2 -translate-y-1/2 z-10 text-primary-300 dark:text-primary-700">
                  <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                  </svg>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
