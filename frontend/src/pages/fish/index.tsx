import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { PublicLayout } from '@/components/layouts/PublicLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

const CACHE_KEY = 'lttms_fish_cache_v1';

const DEMO_FISH_PREVIEWS = [
  {
    listingId: 'preview-tilapia',
    species: 'tilapia',
    form: 'fresh',
    availableKg: 25,
    pricePerKgBirr: 55,
    landingPlace: 'Bahir Dar Landing',
    pickupUntil: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    isPreview: true,
    vendor: { businessName: 'Zege Fishers Cooperative' }
  },
  {
    listingId: 'preview-catfish',
    species: 'catfish',
    form: 'fresh',
    availableKg: 30,
    pricePerKgBirr: 65,
    landingPlace: 'Zege Landing',
    pickupUntil: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    isPreview: true,
    vendor: { businessName: 'Zege Fishers Cooperative' }
  },
  {
    listingId: 'preview-barbus',
    species: 'barbus',
    form: 'dried',
    availableKg: 15,
    pricePerKgBirr: 120,
    landingPlace: 'Gorgora Landing',
    pickupUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    isPreview: true,
    vendor: { businessName: 'Gorgora Shore Fishers' }
  }
];

export default function FishMarketPage() {
  const { t } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineCached, setOfflineCached] = useState(false);
  const [showingPreview, setShowingPreview] = useState(false);

  const [species, setSpecies] = useState('');
  const [form, setForm] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [landingPlace, setLandingPlace] = useState('');
  const [catchDate, setCatchDate] = useState('');

  const [orderQty, setOrderQty] = useState<Record<string, number>>({});
  const [paymentMethod, setPaymentMethod] = useState<Record<string, 'pay_on_pickup' | 'chapa'>>({});

  const [reqForm, setReqForm] = useState({
    species: 'tilapia',
    quantityKg: 25,
    maxPricePerKg: 60,
    deliveryPlace: 'Bahir Dar Landing'
  });

  const loadListings = async () => {
    setLoading(true);
    setOfflineCached(false);
    try {
      const params = new URLSearchParams();
      if (species) params.set('species', species);
      if (form) params.set('form', form);
      if (maxPrice) params.set('maxPrice', maxPrice);
      if (landingPlace) params.set('landingPlace', landingPlace);
      if (catchDate) params.set('catchDate', catchDate);
      const qs = params.toString();
      const res = await apiClient.get<{ success: boolean; data: any[] }>(
        `${API_ENDPOINTS.FISH.LISTINGS}${qs ? `?${qs}` : ''}`
      );
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        setListings(res.data);
        setShowingPreview(false);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(res.data));
        } catch {
          // ignore
        }
      } else {
        setListings(DEMO_FISH_PREVIEWS);
        setShowingPreview(true);
      }
    } catch {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setListings(parsed);
            setOfflineCached(true);
            setShowingPreview(false);
            return;
          }
        }
        setListings(DEMO_FISH_PREVIEWS);
        setShowingPreview(true);
      } catch {
        setListings(DEMO_FISH_PREVIEWS);
        setShowingPreview(true);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadListings();
  }, []);

  const handleOrder = async (listingId: string, isPreview?: boolean) => {
    if (!isAuthenticated) {
      toast.info('Please register or sign in as a Tourist / Customer to place a fish order.');
      router.push('/register?redirect=/fish');
      return;
    }
    if (isPreview) {
      toast.info('This is a sample catch preview. Live orders open when a fisher posts a catch.');
      return;
    }
    try {
      const qty = orderQty[listingId] || 1;
      const pm = paymentMethod[listingId] || 'pay_on_pickup';
      const res = await apiClient.post<{ success: boolean }>(API_ENDPOINTS.FISH.ORDERS, {
        listingId,
        quantityKg: qty,
        paymentMethod: pm
      });
      if (res?.success) {
        toast.success('Fish order placed!');
        await loadListings();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to place fish order');
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      toast.info('Please register or sign in as a Tourist / Customer to post a buyer request.');
      router.push('/register?redirect=/fish');
      return;
    }
    try {
      const res = await apiClient.post<{ success: boolean }>(API_ENDPOINTS.FISH.REQUESTS, reqForm);
      if (res?.success) {
        toast.success('Buyer fish request posted!');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to post fish request');
    }
  };

  return (
    <PublicLayout>
      <Head>
        <title>{t('auth.fishMarketTitle', 'Lake Tana Fish Market')} | LTTMS</title>
      </Head>

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-lake-deep font-heading">
              {t('auth.fishMarketTitle', 'Lake Tana Fish Market')}
            </h1>
            <p className="text-sm text-text-secondary">
              {t('auth.fishMarketSubtitle', 'Order fresh or dried Lake Tana fish directly from verified shore and boat fishers for landing-place pickup.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user?.role === 'vendor' ? (
              <Link
                href="/vendor/fish"
                className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-lake text-white text-sm font-semibold hover:bg-lake-dark transition-colors"
              >
                Manage My Catch →
              </Link>
            ) : (
              <Link
                href="/vendor/register?type=boat_fisher"
                className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg border border-lake text-lake text-sm font-semibold hover:bg-lake/5 transition-colors"
              >
                Sell Your Catch (Fisher) →
              </Link>
            )}
            <Link
              href="/fish/orders"
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-elevated"
            >
              My Fish Orders
            </Link>
          </div>
        </div>

        <Alert variant="warning">
          {t('auth.fishSpoilageNote', 'Fresh fish has no cold-chain storage on the platform. Pick up on the catch date or next day at the agreed landing place.')}
        </Alert>

        {offlineCached && (
          <Alert variant="info">Showing cached fish listings for offline browsing.</Alert>
        )}
        {showingPreview && (
          <Alert variant="info">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Showing Lake Tana fish market catalog previews. Register or sign in as a Tourist / Customer to place live orders.</span>
              {!isAuthenticated && (
                <Link href="/register?redirect=/fish" className="font-bold underline">
                  Register as Tourist / Customer →
                </Link>
              )}
            </div>
          </Alert>
        )}

        <Card className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              placeholder="Species (e.g. tilapia)"
              value={species}
              onChange={(e) => setSpecies(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <select
              value={form}
              onChange={(e) => setForm(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            >
              <option value="">All Forms</option>
              <option value="fresh">Fresh</option>
              <option value="dried">Dried</option>
            </select>
            <input
              type="number"
              min={0}
              placeholder="Max ETB/kg"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="text"
              placeholder="Landing Place"
              value={landingPlace}
              onChange={(e) => setLandingPlace(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="date"
              value={catchDate}
              onChange={(e) => setCatchDate(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
          </div>
          <div className="mt-3 flex justify-end">
            <Button onClick={loadListings} className="min-h-[44px]">Search Fish</Button>
          </div>
        </Card>

        {loading ? (
          <p className="text-sm text-text-muted">Loading fish listings...</p>
        ) : listings.length === 0 ? (
          <Card className="p-8 text-center text-sm text-text-muted">No active fish listings match your filters.</Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {listings.map((l) => (
              <Card key={l.listingId} className="p-4 flex flex-col justify-between space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-base capitalize text-lake-deep">{l.species}</span>
                    <div className="flex items-center gap-1.5">
                      {l.isPreview && <Badge variant="info">Preview</Badge>}
                      <Badge variant={l.form === 'fresh' ? 'success' : 'warning'}>{l.form}</Badge>
                    </div>
                  </div>
                  <p className="text-xs text-text-secondary">
                    {l.vendor?.businessName || 'Fisher'} • {l.landingPlace}
                  </p>
                  <p className="text-sm font-semibold">
                    {l.pricePerKgBirr} ETB/kg • {l.availableKg} kg available
                  </p>
                  <p className="text-[11px] text-text-muted">
                    Pickup until: {new Date(l.pickupUntil).toLocaleString()}
                  </p>
                </div>
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      max={l.availableKg}
                      value={orderQty[l.listingId] ?? 1}
                      onChange={(e) => setOrderQty((p) => ({ ...p, [l.listingId]: Number(e.target.value) }))}
                      className="min-h-[44px] px-2.5 py-1.5 rounded border border-border bg-surface text-xs"
                    />
                    <select
                      value={paymentMethod[l.listingId] || 'pay_on_pickup'}
                      onChange={(e) =>
                        setPaymentMethod((p) => ({ ...p, [l.listingId]: e.target.value as 'pay_on_pickup' | 'chapa' }))
                      }
                      className="min-h-[44px] px-2 py-1.5 rounded border border-border bg-surface text-xs"
                    >
                      <option value="pay_on_pickup">{t('auth.fishPayOnPickup', 'Pay on Pickup')}</option>
                      <option value="chapa">{t('auth.fishPayChapa', 'Pay via Chapa')}</option>
                    </select>
                  </div>
                  <Button onClick={() => handleOrder(l.listingId, l.isPreview)} className="w-full min-h-[44px]">
                    {!isAuthenticated
                      ? 'Register as Tourist to Order'
                      : t('auth.fishOrderNow', 'Place Fish Order')}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}

        <Card className="p-6">
          <h2 className="text-lg font-bold text-lake-deep mb-3">
            {t('auth.fishPostRequest', 'Post Buyer Request (Demand)')}
          </h2>
          <form onSubmit={handleCreateRequest} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Species"
              value={reqForm.species}
              onChange={(e) => setReqForm((p) => ({ ...p, species: e.target.value }))}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="number"
              min={1}
              required
              placeholder="Quantity (kg)"
              value={reqForm.quantityKg}
              onChange={(e) => setReqForm((p) => ({ ...p, quantityKg: Number(e.target.value) }))}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="number"
              min={1}
              required
              placeholder="Max ETB/kg"
              value={reqForm.maxPricePerKg}
              onChange={(e) => setReqForm((p) => ({ ...p, maxPricePerKg: Number(e.target.value) }))}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <input
              type="text"
              required
              placeholder="Pickup Place"
              value={reqForm.deliveryPlace}
              onChange={(e) => setReqForm((p) => ({ ...p, deliveryPlace: e.target.value }))}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
            />
            <div className="sm:col-span-4">
              <Button type="submit" className="min-h-[44px]">
                {t('auth.fishPostRequest', 'Post Buyer Request')}
              </Button>
            </div>
          </form>
        </Card>
      </main>
    </PublicLayout>
  );
}
