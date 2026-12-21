import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import { VendorLayout } from '@/components/layouts/VendorLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useToast } from '@/contexts/ToastContext';
import { useLanguage } from '@/contexts/LanguageContext';

export default function VendorFishMarketPage() {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [data, setData] = useState<{ listings: any[]; orders: any[]; openRequests: any[]; totalEarningsBirr: number }>({
    listings: [],
    orders: [],
    openRequests: [],
    totalEarningsBirr: 0
  });
  const [loading, setLoading] = useState(true);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [form, setForm] = useState({
    species: 'tilapia',
    form: 'fresh',
    availableKg: 40,
    pricePerKgBirr: 55,
    landingPlace: 'Bahir Dar Landing'
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<{ success: boolean; data: typeof data }>(API_ENDPOINTS.FISH.VENDOR_MINE);
      if (res?.success && res.data) setData(res.data);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load seller fish data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const postCatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const now = new Date();
      await apiClient.post(API_ENDPOINTS.FISH.LISTINGS, {
        ...form,
        catchDate: now.toISOString(),
        pickupFrom: now.toISOString(),
        pickupUntil: new Date(now.getTime() + 12 * 3600000).toISOString()
      });
      toast.success('Catch posted!');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to post catch');
    }
  };

  const decideOrder = async (orderId: string, action: 'accept' | 'decline' | 'ready') => {
    try {
      await apiClient.patch(API_ENDPOINTS.FISH.ORDER_DECISION(orderId), { action });
      toast.success(`Order ${action}ed`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Order action failed');
    }
  };

  const handover = async (orderId: string, defaultQty: number) => {
    try {
      await apiClient.post(API_ENDPOINTS.FISH.ORDER_HANDOVER(orderId), {
        finalWeightKg: weights[orderId] || defaultQty
      });
      toast.success('Handover & final weight recorded');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Handover failed');
    }
  };

  const fillRequest = async (reqRow: any) => {
    try {
      const remaining = Number(reqRow.quantityKg) - Number(reqRow.filledKg || 0);
      await apiClient.post(API_ENDPOINTS.FISH.FILL_REQUEST(reqRow.requestId), {
        quantityKg: remaining,
        unitPriceBirr: reqRow.maxPricePerKg
      });
      toast.success('Request filled!');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to fill request');
    }
  };

  return (
    <ProtectedRoute allowedRoles={['vendor', 'admin']}>
      <VendorLayout>
        <Head>
          <title>Fish Seller Dashboard | LTTMS</title>
        </Head>

        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <h1 className="text-xl font-bold text-lake-deep">{t('auth.fishPostCatch', 'Post a Catch')}</h1>
              <span className="text-sm font-semibold text-emerald-700">
                Completed Earnings: {data.totalEarningsBirr} ETB
              </span>
            </div>
            <form onSubmit={postCatch} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <input
                type="text"
                required
                placeholder="Species"
                value={form.species}
                onChange={(e) => setForm((p) => ({ ...p, species: e.target.value }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <select
                value={form.form}
                onChange={(e) => setForm((p) => ({ ...p, form: e.target.value }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              >
                <option value="fresh">Fresh</option>
                <option value="dried">Dried</option>
              </select>
              <input
                type="number"
                min={1}
                required
                placeholder="Kg"
                value={form.availableKg}
                onChange={(e) => setForm((p) => ({ ...p, availableKg: Number(e.target.value) }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="number"
                min={1}
                required
                placeholder="ETB / kg"
                value={form.pricePerKgBirr}
                onChange={(e) => setForm((p) => ({ ...p, pricePerKgBirr: Number(e.target.value) }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <Button type="submit" className="min-h-[44px]">{t('auth.fishPostCatch', 'Post a Catch')}</Button>
            </form>
          </Card>

          <Card className="p-6 space-y-3">
            <h2 className="text-lg font-bold text-lake-deep">Incoming Fish Orders ({data.orders.length})</h2>
            {loading ? (
              <p className="text-sm text-text-muted">Loading...</p>
            ) : (
              data.orders.map((o) => (
                <div key={o.orderId} className="p-3 rounded-lg border border-border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{o.buyer?.businessName || o.buyer?.name}</span>
                      <Badge variant={o.status === 'completed' ? 'success' : 'warning'}>{o.status}</Badge>
                    </div>
                    <p>{o.quantityKg} kg @ {o.unitPriceBirr} ETB/kg • Total: {o.totalAmount} ETB</p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {o.status === 'pending' && (
                      <>
                        <Button size="sm" onClick={() => decideOrder(o.orderId, 'accept')}>Accept</Button>
                        <Button size="sm" variant="outline" onClick={() => decideOrder(o.orderId, 'decline')}>Decline</Button>
                      </>
                    )}
                    {['accepted', 'ready'].includes(o.status) && (
                      <>
                        <input
                          type="number"
                          step={0.5}
                          placeholder="Final kg"
                          value={weights[o.orderId] ?? o.quantityKg}
                          onChange={(e) => setWeights((p) => ({ ...p, [o.orderId]: Number(e.target.value) }))}
                          className="w-24 min-h-[36px] px-2 rounded border border-border bg-surface text-xs"
                        />
                        <Button size="sm" onClick={() => handover(o.orderId, o.quantityKg)}>Record Handover</Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </Card>

          <Card className="p-6 space-y-3">
            <h2 className="text-lg font-bold text-lake-deep">Open Buyer Requests ({data.openRequests.length})</h2>
            {data.openRequests.map((r) => (
              <div key={r.requestId} className="p-3 rounded-lg border border-border text-xs flex items-center justify-between gap-2">
                <div>
                  <span className="font-bold capitalize">{r.species}</span> • {r.quantityKg - (r.filledKg || 0)} kg remaining • Max {r.maxPricePerKg} ETB/kg
                </div>
                <Button size="sm" onClick={() => fillRequest(r)}>Fill Request</Button>
              </div>
            ))}
          </Card>
        </div>
      </VendorLayout>
    </ProtectedRoute>
  );
}
