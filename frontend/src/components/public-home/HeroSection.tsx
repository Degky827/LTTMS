import React from 'react'
import Image from 'next/image'
import { useLanguage } from '@/contexts/LanguageContext'
import { HeroSearch } from './HeroSearch'

export const HeroSection: React.FC = () => {
  const { language } = useLanguage()
  const isAm = language === 'am'

  return (
    <section className="relative overflow-hidden bg-[#0A1F17] transition-colors">
      <div className="relative min-h-[520px] sm:min-h-[580px] lg:min-h-[620px] flex items-center">
        {/*
          TODO: Replace this placeholder image with a licensed or self-owned Lake Tana
          photograph before production launch.
        */}
        <div className="absolute inset-0 z-0">
          <Image
            src="/images/lake-tana-hero.jpg"
            alt="Calm waters of Lake Tana near Bahir Dar with traditional papyrus tankwa boats and a forested island peninsula"
            width={1280}
            height={720}
            priority
            quality={72}
            sizes="100vw"
            className="w-full h-full object-cover object-center"
          />
          {/* High-contrast dark gradient overlay for WCAG AA text legibility */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0A1F17]/90 via-[#0A1F17]/75 to-[#0A1F17]/40 pointer-events-none" />
        </div>

        {/* Hero Content */}
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full py-12 sm:py-16 lg:py-20">
          <div className="max-w-3xl text-left">
            <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-extrabold font-heading text-white tracking-tight leading-[1.12] mb-4">
              {isAm
                ? 'በጣና ሐይቅ ዙሪያ የተረጋገጡ የኢኮ-ቱሪዝም ጉዞዎችን ይያዙ'
                : 'Book verified eco-tours around Lake Tana'}
            </h1>

            <p className="text-base sm:text-lg text-slate-100 max-w-2xl leading-relaxed mb-7 font-normal">
              {isAm
                ? 'በጣና ሐይቅ ዙሪያ የተረጋገጡ ኢኮ-ሎጆችን፣ የጀልባ ጉዞዎችን እና ባህላዊ ጉብኝቶችን ይያዙ።'
                : 'Book verified eco-lodges, boat tours and cultural visits around Lake Tana.'}
            </p>

            {/* Floating Search Bar */}
            <div className="relative z-20">
              <HeroSearch />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
