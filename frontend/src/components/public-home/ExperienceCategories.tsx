import React from 'react'
import Link from 'next/link'
import { useLanguage } from '@/contexts/LanguageContext'

export const ExperienceCategories: React.FC = () => {
  const { language } = useLanguage()
  const isAm = language === 'am'

  const categories = [
    {
      id: 'hotel',
      titleEn: 'Eco-lodges',
      titleAm: 'ኢኮ-ሎጆች',
      descEn: 'Solar-powered lakeside stays and community eco-resorts in Bahir Dar.',
      descAm: 'በባሕር ዳር ዳርቻ ለአካባቢ ተስማሚ የሆኑ ሎጆች እና ማረፊያዎች።',
      color: 'from-eco/15 to-eco-light/50 text-eco border-eco/20',
    },
    {
      id: 'boat',
      titleEn: 'Boat tours',
      titleAm: 'የጀልባ ጉዞዎች',
      descEn: 'Licensed cooperative boat charters, island transfers, and sunset cruises.',
      descAm: 'የተረጋገጡ የጀልባ ጉዞዎች፣ የደሴት ማመላለሻዎች እና የጀንበር መጥለቂያ ክሩዞች።',
      color: 'from-lake/15 to-lake-light/50 text-lake border-lake/20',
    },
    {
      id: 'monastery',
      titleEn: 'Monasteries & cultural visits',
      titleAm: 'ገዳማት እና ባህላዊ ጉብኝቶች',
      descEn: '14th-century island monasteries, coffee forests, and traditional buna ceremonies.',
      descAm: 'የ14ኛው ክፍለ ዘመን ደሴት ገዳማት፣ የቡና ደኖች እና ባህላዊ ሥነ-ሥርዓቶች።',
      color: 'from-amber/20 to-amber/5 text-amber-800 border-amber/30',
    },
    {
      id: 'wildlife',
      titleEn: 'Nature & bird walks',
      titleAm: 'ተፈጥሮ እና የአእዋፋት ጉዞ',
      descEn: 'Blue Nile outlet wetlands, pelican roosts, and guided Tis Issat trails.',
      descAm: 'የዓባይ መውጫ ረግረጋማ ቦታዎች፣ የአእዋፋት ምልከታ እና የጢስ ዓባይ የእግር ጉዞዎች።',
      color: 'from-emerald-500/15 to-teal-500/10 text-emerald-800 border-emerald-500/20',
    },
  ]

  return (
    <section className="py-12 sm:py-16 bg-white dark:bg-surface-dark transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-2">
          <div>
            <h2 className="text-2xl sm:text-3xl font-extrabold font-heading text-text-primary">
              {isAm ? 'በምድብ ያስሱ' : 'Browse by category'}
            </h2>
            <p className="text-sm text-text-secondary mt-1">
              {isAm
                ? 'በጣና ሐይቅ ዙሪያ ዋና ዋና የቱሪዝም አገልግሎቶችን ይምረጡ'
                : 'Choose from four core Lake Tana experiences'}
            </p>
          </div>
          <Link
            href="/explore"
            className="inline-flex items-center min-h-[44px] text-xs font-bold text-lake hover:underline"
          >
            {isAm ? 'ሁሉንም ይመልከቱ →' : 'View all services →'}
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`/services?type=${cat.id}`}
              className={`group rounded-2xl border bg-gradient-to-br ${cat.color} p-6 flex flex-col justify-between min-h-[168px] hover:shadow-lg transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake`}
            >
              <div>
                <h3 className="text-lg font-extrabold font-heading text-text-primary group-hover:text-lake transition-colors">
                  {isAm ? cat.titleAm : cat.titleEn}
                </h3>
                <p className="text-xs sm:text-sm text-text-secondary mt-2 leading-relaxed">
                  {isAm ? cat.descAm : cat.descEn}
                </p>
              </div>
              <span className="mt-4 inline-flex items-center text-xs font-bold text-lake">
                {isAm ? 'አሁን ያስሱ →' : 'Explore →'}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
