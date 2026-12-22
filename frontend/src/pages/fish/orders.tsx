import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import { PublicLayout } from '@/components/layouts/PublicLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useToast } from '@/contexts/ToastContext';
import { useLanguage } from '@/contexts/LanguageContext';

export default function BuyerFishOrdersPage() {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [ratings, setRatings] = useState<Record<string, number>>({});

  const loadOrders = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<{ success: boolean; data: any[] }>(API_ENDPOINTS.FISH.MY_ORDERS);
      if (res?.success && Array.isArray(res.data)) setOrders(res.data);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const confirmReceipt = async (orderId: string) => {
    try {
      await apiClient.post(API_ENDPOINTS.FISH.ORDER_CONFIRM_RECEIPT(orderId), {
        sellerRating: ratings[orderId] || 5
      });
      toast.success('Receipt confirmed!');
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to confirm receipt');
    }
  };

  return (
    <ProtectedRoute>
      <PublicLayout>
        <Head>
          <title>My Fish Orders | LTTMS</title>
        </Head>
        <main className="max-w-4xl mx-auto px-4 py-8 space-y-4">
          <h1 className="text-2xl font-bold text-lake-deep">My Fish Orders</h1>
          {loading ? (
            <p className="text-sm text-text-muted">Loading...</p>
          ) : orders.length === 0 ? (
            <Card className="p-6 text-sm text-text-muted">You have not placed any fish orders yet.</Card>
          ) : (
            orders.map((o) => (
              <Card key={o.orderId} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-lake-deep capitalize">
                      {o.listing?.species || 'Fish Order'}
                    </span>
                    <Badge variant={o.status === 'completed' ? 'success' : 'warning'}>{o.status}</Badge>
                  </div>
                  <p>
                    Vendor: {o.vendor?.businessName} • Ordered: {o.quantityKg} kg
                    {o.finalWeightKg ? ` • Final Weight: ${o.finalWeightKg} kg` : ''}
                  </p>
                  <p className="font-semibold">
                    Total: {o.totalAmount} ETB ({o.paymentMethod})
                  </p>
                </div>
                {['handed_over', 'ready', 'accepted'].includes(o.status) && (
                  <div className="flex items-center gap-2">
                    <select
                      value={ratings[o.orderId] || 5}
                      onChange={(e) => setRatings((p) => ({ ...p, [o.orderId]: Number(e.target.value) }))}
                      className="min-h-[44px] px-2 rounded border border-border bg-surface text-xs"
                    >
                      <option value={5}>5 ★</option>
                      <option value={4}>4 ★</option>
                      <option value={3}>3 ★</option>
                      <option value={2}>2 ★</option>
                      <option value={1}>1 ★</option>
                    </select>
                    <Button onClick={() => confirmReceipt(o.orderId)} className="min-h-[44px]">
                      {t('auth.fishConfirmReceipt', 'Confirm Receipt & Rate')}
                    </Button>
                  </div>
                )}
              </Card>
            ))
          )}
        </main>
      </PublicLayout>
    </ProtectedRoute>
  );
}
