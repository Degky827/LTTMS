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

        {/* Direct Marketplace Services: Rentals & Fish Market */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
          <Link
            href="/rentals"
            className="group rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-500/10 to-cyan-500/5 p-6 flex flex-col justify-between hover:shadow-lg transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          >
            <div>
              <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300 mb-1">
                {isAm ? 'ቀጥተኛ የመሣሪያ ኪራይ' : 'Water Equipment & Vessels'}
              </span>
              <h3 className="text-lg font-extrabold font-heading text-text-primary group-hover:text-lake transition-colors">
                {isAm ? 'የጀልባ እና የውሃ መሣሪያ ኪራይ' : 'Boat & Equipment Rentals'}
              </h3>
              <p className="text-xs sm:text-sm text-text-secondary mt-2 leading-relaxed">
                {isAm
                  ? 'ታንኳ፣ የሞተር ጀልባ፣ ካያክ፣ የሕይወት ጃኬት እና የዓሣ ማጥመጃ መሣሪያዎችን በሰዓት ወይም በቀን ከተረጋገጡ ባለቤቶች ይከራዩ።'
                  : 'Book tankwas, motor boats, kayaks, life jackets, and fishing gear by the hour or day with verified operators and safety checklists.'}
              </p>
            </div>
            <span className="mt-4 inline-flex items-center text-xs font-bold text-lake">
              {isAm ? 'ኪራዮችን ያስሱ →' : 'Browse Rentals →'}
            </span>
          </Link>

          <Link
            href="/fish"
            className="group rounded-2xl border border-teal-500/25 bg-gradient-to-br from-teal-500/10 to-emerald-500/5 p-6 flex flex-col justify-between hover:shadow-lg transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          >
            <div>
              <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300 mb-1">
                {isAm ? 'የጣና ሐይቅ ቀጥተኛ ገበያ' : 'Direct Landing-Place Pickup'}
              </span>
              <h3 className="text-lg font-extrabold font-heading text-text-primary group-hover:text-lake transition-colors">
                {isAm ? 'የጣና ሐይቅ የዓሣ ገበያ' : 'Lake Tana Fish Market'}
              </h3>
              <p className="text-xs sm:text-sm text-text-secondary mt-2 leading-relaxed">
                {isAm
                  ? 'ትኩስ እና የደረቀ ቲላፒያ፣ ካትፊሽ እና ባርቡስ በቀጥታ ከዓሣ አጥማጆች ይዘዙ ወይም የጅምላ ፍላጎት ይለጥፉ።'
                  : 'Order fresh or dried tilapia, catfish, and barbus directly from verified Lake Tana fishers, or post bulk buyer requests for pickup.'}
              </p>
            </div>
            <span className="mt-4 inline-flex items-center text-xs font-bold text-lake">
              {isAm ? 'የዓሣ ገበያን ይክፈቱ →' : 'Open Fish Market →'}
            </span>
          </Link>
        </div>
      </div>
    </section>
  )
}
