import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { PublicLayout } from '@/components/layouts/PublicLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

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
  isPreview?: boolean;
  photos?: string[];
  vendor?: {
    businessName: string;
    location: string;
    verificationStatus: string;
  };
}

const DEMO_RENTAL_PREVIEWS: RentalItemCard[] = [
  {
    itemId: 'preview-tankwa',
    itemType: 'tankwa',
    name: 'Blue Nile Tankwa (Papyrus Boat)',
    capacityPersons: 4,
    motorised: false,
    pricePerHourBirr: 300,
    pricePerDayBirr: 1200,
    depositBirr: 500,
    lifeJacketsAvailable: 4,
    isPreview: true,
    vendor: { businessName: 'Tana Boat Cooperative', location: 'Bahir Dar Pier 1', verificationStatus: 'approved' }
  },
  {
    itemId: 'preview-motor',
    itemType: 'motor_boat',
    name: 'Lake Tana Explorer Motor Boat',
    capacityPersons: 8,
    motorised: true,
    pricePerHourBirr: 900,
    pricePerDayBirr: 4500,
    depositBirr: 1500,
    lifeJacketsAvailable: 10,
    isPreview: true,
    vendor: { businessName: 'Tana Boat Cooperative', location: 'Bahir Dar Pier 1', verificationStatus: 'approved' }
  },
  {
    itemId: 'preview-kayak',
    itemType: 'kayak',
    name: 'Papyrus Solo Kayak',
    capacityPersons: 1,
    motorised: false,
    pricePerHourBirr: 200,
    pricePerDayBirr: 800,
    depositBirr: 300,
    lifeJacketsAvailable: 2,
    isPreview: true,
    vendor: { businessName: 'Zege Eco Rentals', location: 'Zege Peninsula', verificationStatus: 'approved' }
  }
];

export default function RentalsBrowsePage() {
  const { t } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const [items, setItems] = useState<RentalItemCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineCached, setOfflineCached] = useState(false);
  const [showingPreview, setShowingPreview] = useState(false);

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
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        setItems(res.data);
        setShowingPreview(false);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(res.data));
        } catch {
          // ignore storage quota errors
        }
      } else {
        setItems(DEMO_RENTAL_PREVIEWS);
        setShowingPreview(true);
      }
    } catch {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setItems(parsed);
            setOfflineCached(true);
            setShowingPreview(false);
            return;
          }
        }
        setItems(DEMO_RENTAL_PREVIEWS);
        setShowingPreview(true);
      } catch {
        setItems(DEMO_RENTAL_PREVIEWS);
        setShowingPreview(true);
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
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-lake-deep font-heading">
                {t('auth.rentalsTitle', 'Boat & Water Equipment Rentals')}
              </h1>
              <p className="text-sm text-text-secondary">
                {t('auth.rentalsSubtitle', 'Rent tankwas, motor boats, kayaks, life jackets, and fishing gear directly from verified Lake Tana owners.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {user?.role === 'vendor' ? (
                <Link
                  href="/vendor/rentals"
                  className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors"
                >
                  Manage My Rentals →
                </Link>
              ) : (
                <Link
                  href="/vendor/register?type=rental_owner"
                  className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg border border-lake text-lake text-sm font-semibold hover:bg-lake/5 transition-colors"
                >
                  List Your Boat / Equipment →
                </Link>
              )}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {t('auth.rentalEcoNote', 'Eco Tip: Non-motorised tankwas and kayaks produce zero fuel emissions and protect Lake Tana’s wetlands.')}
          </div>
          {offlineCached && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Showing cached rentals for offline browsing.
            </div>
          )}
          {showingPreview && (
            <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 flex flex-wrap items-center justify-between gap-2">
              <span>Showing Lake Tana rental catalog previews. Register or sign in as a Tourist / Customer to book live equipment.</span>
              {!isAuthenticated && (
                <Link href="/register?redirect=/rentals" className="font-bold underline">
                  Register as Tourist / Customer →
                </Link>
              )}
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
                    <div className="flex items-center gap-1.5">
                      {item.isPreview && <Badge variant="info">Preview</Badge>}
                      <span className="text-xs font-mono uppercase text-text-muted">{item.itemType}</span>
                    </div>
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
                {item.isPreview || !isAuthenticated ? (
                  <Button
                    type="button"
                    onClick={() => {
                      if (!isAuthenticated) {
                        toast.info('Please register or sign in as a Tourist / Customer to book rentals.');
                        router.push(`/register?redirect=${encodeURIComponent(item.isPreview ? '/rentals' : `/rentals/${item.itemId}`)}`);
                      } else {
                        toast.info('This is a sample catalog preview. Live bookings open once a local vendor publishes this item.');
                      }
                    }}
                    className="w-full min-h-[44px]"
                  >
                    {!isAuthenticated ? 'Register as Tourist to Book' : 'View Details & Book'}
                  </Button>
                ) : (
                  <Link
                    href={`/rentals/${item.itemId}`}
                    className="inline-flex items-center justify-center min-h-[44px] w-full rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors"
                  >
                    View Details & Book
                  </Link>
                )}
              </Card>
            ))}
          </div>
        )}
      </main>
    </PublicLayout>
  );
}
