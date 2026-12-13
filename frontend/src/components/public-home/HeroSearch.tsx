import React, { useState } from 'react'
import { useRouter } from 'next/router'
import { useLanguage } from '@/contexts/LanguageContext'

export const HeroSearch: React.FC = () => {
  const router = useRouter()
  const { language } = useLanguage()
  const isAm = language === 'am'

  const [serviceType, setServiceType] = useState('')
  const [destination, setDestination] = useState('')
  const [date, setDate] = useState('')
  const [groupSize, setGroupSize] = useState('2')

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const params = new URLSearchParams()
    if (serviceType) params.set('type', serviceType)
    if (destination) params.set('destination', destination)
    if (date) params.set('date', date)
    if (groupSize) params.set('group', groupSize)
    router.push(`/services?${params.toString()}`)
  }

  const todayStr = new Date().toISOString().split('T')[0]

  return (
    <form
      onSubmit={handleSearch}
      className="w-full max-w-5xl bg-white rounded-2xl lg:rounded-full shadow-2xl border border-neutral-200 p-3 sm:p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 items-stretch lg:items-center gap-2.5 lg:gap-1 text-left"
    >
      {/* 1. Service Type */}
      <div className="lg:col-span-3 min-w-0 px-2.5 py-1">
        <label htmlFor="hero-service-type" className="block text-[10px] font-bold uppercase tracking-wider text-neutral-600 mb-0.5">
          {isAm ? 'የአገልግሎት አይነት' : 'Service type'}
        </label>
        <select
          id="hero-service-type"
          value={serviceType}
          onChange={(e) => setServiceType(e.target.value)}
          className="w-full min-h-[44px] text-sm text-neutral-900 font-semibold bg-transparent outline-none cursor-pointer"
        >
          <option value="">{isAm ? 'ሁሉም አገልግሎቶች' : 'All services'}</option>
          <option value="hotel">{isAm ? 'ኢኮ-ሎጆች' : 'Eco-lodges'}</option>
          <option value="boat">{isAm ? 'የጀልባ ጉዞዎች' : 'Boat tours'}</option>
          <option value="monastery">{isAm ? 'ገዳማት እና ባህል' : 'Monasteries & cultural'}</option>
          <option value="wildlife">{isAm ? 'ተፈጥሮ እና አእዋፋት' : 'Nature & bird walks'}</option>
        </select>
      </div>

      {/* 2. Destination */}
      <div className="lg:col-span-3 min-w-0 px-2.5 py-1 border-t sm:border-t-0 lg:border-l border-neutral-200">
        <label htmlFor="hero-destination" className="block text-[10px] font-bold uppercase tracking-wider text-neutral-600 mb-0.5">
          {isAm ? 'መዳረሻ' : 'Destination'}
        </label>
        <select
          id="hero-destination"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          className="w-full min-h-[44px] text-sm text-neutral-900 font-semibold bg-transparent outline-none cursor-pointer"
        >
          <option value="">{isAm ? 'ሁሉም መዳረሻዎች' : 'All destinations'}</option>
          <option value="zege-peninsula">Zege Peninsula</option>
          <option value="ura-kidane-mehret">Ura Kidane Mehret</option>
          <option value="kibran-gebriel">Kibran Gebriel</option>
          <option value="tana-qirqos">Tana Qirqos</option>
          <option value="blue-nile-falls">Blue Nile Falls</option>
          <option value="bahir-dar">Bahir Dar Waterfront</option>
        </select>
      </div>

      {/* 3. Date (generous width so yyyy-mm-dd + icon never clips) */}
      <div className="lg:col-span-3 min-w-0 px-2.5 py-1 border-t lg:border-t-0 lg:border-l border-neutral-200">
        <label htmlFor="hero-date" className="block text-[10px] font-bold uppercase tracking-wider text-neutral-600 mb-0.5">
          {isAm ? 'ቀን' : 'Date'}
        </label>
        <input
          id="hero-date"
          type="date"
          min={todayStr}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-full min-w-[140px] min-h-[44px] text-sm text-neutral-900 font-semibold bg-transparent outline-none cursor-pointer"
        />
      </div>

      {/* 4. Group size */}
      <div className="lg:col-span-1 min-w-0 px-2.5 py-1 border-t lg:border-t-0 lg:border-l border-neutral-200">
        <label htmlFor="hero-group" className="block text-[10px] font-bold uppercase tracking-wider text-neutral-600 mb-0.5">
          {isAm ? 'ብዛት' : 'Guests'}
        </label>
        <select
          id="hero-group"
          value={groupSize}
          onChange={(e) => setGroupSize(e.target.value)}
          className="w-full min-h-[44px] text-sm text-neutral-900 font-semibold bg-transparent outline-none cursor-pointer"
        >
          {[1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map((num) => (
            <option key={num} value={String(num)}>
              {num}
            </option>
          ))}
        </select>
      </div>

      {/* Search Submit */}
      <div className="sm:col-span-2 lg:col-span-2 flex items-center">
        <button
          type="submit"
          className="w-full min-h-[46px] px-5 py-3 rounded-xl lg:rounded-full bg-[#244B3A] hover:bg-[#1a382b] text-white text-sm font-bold shadow-lg transition-all flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
        >
          <span>{isAm ? 'ፈልግ' : 'Search'}</span>
        </button>
      </div>
    </form>
  )
}
