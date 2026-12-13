import React from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { PublicNavbar } from '@/components/public-home/PublicNavbar'
import { HeroSection } from '@/components/public-home/HeroSection'
import { ExperienceCategories } from '@/components/public-home/ExperienceCategories'
import { FeaturedExperiences } from '@/components/public-home/FeaturedExperiences'
import { TrustedVendors } from '@/components/public-home/TrustedVendors'
import { HowItWorks } from '@/components/public-home/HowItWorks'
import { EcoTourismSection } from '@/components/public-home/EcoTourismSection'
import { BecomeVendorSection } from '@/components/public-home/BecomeVendorSection'
import { PublicFooter } from '@/components/public-home/PublicFooter'
import { useLanguage } from '@/contexts/LanguageContext'

export default function HomePage() {
  const { language } = useLanguage()
  const isAm = language === 'am'

  return (
    <div className="min-h-screen flex flex-col bg-surface text-text-primary selection:bg-primary-500 selection:text-white transition-colors duration-200">
      <Head>
        <title>Lake Tana Eco-Tourism &amp; Booking Marketplace | LTTMS</title>
        <meta
          name="description"
          content="Book verified eco-lodges, boat tours and cultural visits around Lake Tana, Bahir Dar, Ethiopia."
        />
        <meta property="og:title" content="Lake Tana Eco-Tourism & Booking Marketplace | LTTMS" />
        <meta
          property="og:description"
          content="Book verified eco-lodges, boat tours and cultural visits around Lake Tana."
        />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="/images/fixedbgforhomepage.jpg" />
      </Head>

      {/* 1. Header */}
      <PublicNavbar />

      {/* Main 8-Section Flow */}
      <main className="flex-1">
        {/* 2. Hero with search */}
        <div id="home" className="scroll-mt-20">
          <HeroSection />
        </div>

        {/* 3. Four large category tiles */}
        <div id="explore" className="scroll-mt-20">
          <ExperienceCategories />
        </div>

        {/* 4. Featured services (with verified tick, ETB price, rating, eco-badge & verified-reviews strip) */}
        <div id="experiences" className="scroll-mt-20">
          <FeaturedExperiences />
        </div>

        {/* 5. Why book here? (trust + verified operators) */}
        <div id="why-book" className="scroll-mt-20">
          <TrustedVendors />
        </div>

        {/* 6. How it works */}
        <div id="how-it-works" className="scroll-mt-20">
          <HowItWorks />
        </div>

        {/* 7. Eco-tourism (published checkable badge criteria + eco tips link) */}
        <div id="eco-tourism" className="scroll-mt-20">
          <EcoTourismSection />
          <div className="bg-surface-muted/40 py-4 text-center border-t border-surface-border">
            <p className="text-xs text-text-secondary px-4">
              {isAm
                ? 'ስለ ጣና ሐይቅ ዩኔስኮ ባዮስፌር እና ታሪክ የበለጠ ለማወቅ፦ '
                : 'Discover the heritage of Lake Tana UNESCO Biosphere Reserve — '}
              <Link href="/about" className="font-bold text-lake hover:underline">
                {isAm ? 'ታሪኩን ያንብቡ →' : 'Read our story →'}
              </Link>
            </p>
          </div>
        </div>

        {/* 8. Single Vendor Call-to-Action */}
        <div id="for-vendors" className="scroll-mt-20">
          <BecomeVendorSection />
        </div>
      </main>

      {/* 9. Footer */}
      <div id="contact" className="scroll-mt-20">
        <PublicFooter />
      </div>
    </div>
  )
}
