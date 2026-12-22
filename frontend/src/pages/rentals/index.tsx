import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { PublicLayout } from '@/components/layouts/PublicLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useLanguage } from '@/contexts/LanguageContext';

const CACHE_KEY = 'lttms_rentals_cache_v1';

interface RentalItemCard {
  itemId: string;
  itemType: string;
  name: string;
  capacityPersons: number;
  motorised: boolean;
  pricePerHourBirr: number;
  pricePerDayBirr: number;
  depositBirr: number;
  lifeJacketsAvailable: number;
  photos?: string[];
  vendor?: {
    businessName: string;
    location: string;
    verificationStatus: string;
  };
}

export default function RentalsBrowsePage() {
  const { t } = useLanguage();
  const [items, setItems] = useState<RentalItemCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineCached, setOfflineCached] = useState(false);

  const [itemType, setItemType] = useState('');
  const [nonMotorisedOnly, setNonMotorisedOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [minCapacity, setMinCapacity] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [date, setDate] = useState('');

  const loadRentals = async () => {
    setLoading(true);
    setOfflineCached(false);
    try {
      const params = new URLSearchParams();
      if (itemType) params.set('itemType', itemType);
      if (nonMotorisedOnly) params.set('motorised', 'false');
      if (verifiedOnly) params.set('verifiedVendor', 'true');
      if (minCapacity) params.set('minCapacity', minCapacity);
      if (maxPrice) params.set('maxPrice', maxPrice);
      if (date) params.set('date', date);

      const qs = params.toString();
      const res = await apiClient.get<{ success: boolean; data: RentalItemCard[] }>(
        `${API_ENDPOINTS.RENTALS.LIST}${qs ? `?${qs}` : ''}`
      );
      if (res?.success && Array.isArray(res.data)) {
        setItems(res.data);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(res.data));
        } catch {
          // ignore storage quota errors
        }
      }
    } catch {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          setItems(JSON.parse(cached));
          setOfflineCached(true);
        }
      } catch {
        setItems([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRentals();
  }, []);

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.rentalsTitle', 'Boat & Water Equipment Rentals')} | LTTMS</title>
      </Head>

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold text-lake-deep font-heading">
            {t('auth.rentalsTitle', 'Boat & Water Equipment Rentals')}
          </h1>
          <p className="text-sm text-text-secondary">
            {t('auth.rentalsSubtitle', 'Rent tankwas, motor boats, kayaks, life jackets, and fishing gear directly from verified Lake Tana owners.')}
          </p>
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {t('auth.rentalEcoNote', 'Eco Tip: Non-motorised tankwas and kayaks produce zero fuel emissions and protect Lake Tana’s wetlands.')}
          </div>
          {offlineCached && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Showing cached rentals for offline browsing.
            </div>
          )}
        </div>

        <Card className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            >
              <option value="">All Equipment</option>
              <option value="tankwa">{t('auth.rentalType_tankwa', 'Tankwa (Papyrus Boat)')}</option>
              <option value="motor_boat">{t('auth.rentalType_motor_boat', 'Motor Boat')}</option>
              <option value="kayak">{t('auth.rentalType_kayak', 'Kayak')}</option>
              <option value="life_jacket">{t('auth.rentalType_life_jacket', 'Life Jacket')}</option>
              <option value="fishing_gear">{t('auth.rentalType_fishing_gear', 'Fishing Gear')}</option>
            </select>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="number"
              min={1}
              placeholder="Min Capacity"
              value={minCapacity}
              onChange={(e) => setMinCapacity(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="number"
              min={0}
              placeholder="Max ETB/hr"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <label className="min-h-[44px] flex items-center gap-2 text-xs font-medium px-2 cursor-pointer">
              <input
                type="checkbox"
                checked={nonMotorisedOnly}
                onChange={(e) => setNonMotorisedOnly(e.target.checked)}
              />
              {t('auth.rentalNonMotorisedOnly', 'Non-motorised (Eco) only')}
            </label>
            <label className="min-h-[44px] flex items-center gap-2 text-xs font-medium px-2 cursor-pointer">
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => setVerifiedOnly(e.target.checked)}
              />
              {t('auth.rentalVerifiedOnly', 'Verified vendors only')}
            </label>
          </div>
          <div className="mt-3 flex justify-end">
            <Button onClick={loadRentals} className="min-h-[44px]">
              Search Rentals
            </Button>
          </div>
        </Card>

        {loading ? (
          <p className="text-sm text-text-muted">Loading rentals...</p>
        ) : items.length === 0 ? (
          <Card className="p-8 text-center text-sm text-text-muted">
            No rental items match your current filters.
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => (
              <Card key={item.itemId} className="p-4 flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={item.motorised ? 'warning' : 'success'}>
                      {item.motorised ? 'Motorised' : 'Eco / Non-motorised'}
                    </Badge>
                    <span className="text-xs font-mono uppercase text-text-muted">{item.itemType}</span>
                  </div>
                  <h2 className="text-base font-bold text-lake-deep">{item.name}</h2>
                  <p className="text-xs text-text-secondary">
                    {item.vendor?.businessName || 'Local Operator'} • {item.vendor?.location || 'Bahir Dar'}
                  </p>
                  <div className="text-xs text-text-primary space-y-0.5">
                    <p>Capacity: <strong>{item.capacityPersons}</strong> persons • Life jackets: <strong>{item.lifeJacketsAvailable}</strong></p>
                    <p>Rate: <strong>{item.pricePerHourBirr} ETB/hr</strong> {item.pricePerDayBirr > 0 ? `• ${item.pricePerDayBirr} ETB/day` : ''}</p>
                    <p className="text-text-muted">Handover deposit: {item.depositBirr} ETB (paid to vendor)</p>
                  </div>
                </div>
                <Link
                  href={`/rentals/${item.itemId}`}
                  className="inline-flex items-center justify-center min-h-[44px] w-full rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors"
                >
                  View Details & Book
                </Link>
              </Card>
            ))}
          </div>
        )}
      </main>
    </PublicLayout>
  );
}
