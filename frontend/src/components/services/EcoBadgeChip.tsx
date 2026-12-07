import React from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export type EcoBadgeTier = 'bronze' | 'silver' | 'gold' | 'platinum' | string

export interface EcoBadgeChipProps {
  name?: string
  tier?: EcoBadgeTier
  size?: 'sm' | 'md'
  className?: string
}

export function normalizeEcoTier(tier?: string): 'bronze' | 'silver' | 'gold' | 'platinum' {
  const value = (tier || 'bronze').toLowerCase()
  if (value === 'platinum' || value === 'gold' || value === 'silver' || value === 'bronze') {
    return value
  }
  return 'bronze'
}

export function getEcoBadgeDisplay(
  name?: string,
  tier?: string,
  t?: (key: string, fallback?: string) => string
) {
  const normalizedTier = normalizeEcoTier(tier)
  const tierKeyMap: Record<string, { key: string; fallback: string }> = {
    bronze: { key: 'servicesComponents.tierBronze', fallback: 'Bronze' },
    silver: { key: 'servicesComponents.tierSilver', fallback: 'Silver' },
    gold: { key: 'servicesComponents.tierGold', fallback: 'Gold' },
    platinum: { key: 'servicesComponents.tierPlatinum', fallback: 'Platinum' },
  }
  const tierMeta = tierKeyMap[normalizedTier]
  const tierLabel = t ? t(tierMeta.key, tierMeta.fallback) : tierMeta.fallback
  const badgeName = name && name.trim().length > 0
    ? name.trim()
    : (t ? t('servicesComponents.ecoCertified', 'Eco Certified') : 'Eco Certified')

  const ariaTemplate = t
    ? t('servicesComponents.ecoBadgeAria', '{name} ({tier} eco-badge)')
    : '{name} ({tier} eco-badge)'

  return {
    badgeName,
    tierLabel,
    normalizedTier,
    ariaLabel: ariaTemplate.replace('{name}', badgeName).replace('{tier}', tierLabel),
  }
}

export const EcoBadgeChip: React.FC<EcoBadgeChipProps> = ({
  name,
  tier = 'bronze',
  size = 'sm',
  className,
}) => {
  const { t } = useLanguage()
  const { badgeName, tierLabel, ariaLabel } = getEcoBadgeDisplay(name, tier, t)

  return (
    <span
      role="status"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center rounded-full border border-eco/30 bg-eco-light text-eco font-semibold whitespace-nowrap dark:bg-eco/20 dark:text-eco-light',
        size === 'sm' ? 'px-2.5 py-0.5 text-[11px] gap-1' : 'px-3 py-1 text-xs gap-1.5',
        className
      )}
    >
      <svg
        className={cn('shrink-0', size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5')}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 21c-4.5-2.5-7-6.5-7-11a7 7 0 0114 0c0 4.5-2.5 8.5-7 11z"
        />
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v7" />
      </svg>
      <span>{badgeName}</span>
      <span className="opacity-80">· {tierLabel}</span>
    </span>
  )
}
