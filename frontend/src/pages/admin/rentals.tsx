import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import { AdminLayout } from '@/components/layouts/AdminLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useToast } from '@/contexts/ToastContext';

export default function AdminRentalsMonitoringPage() {
  const { toast } = useToast();
  const [data, setData] = useState<{ items: any[]; rentals: any[] }>({ items: [], rentals: [] });
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<{ success: boolean; data: { items: any[]; rentals: any[] } }>(
        API_ENDPOINTS.RENTALS.ADMIN_MONITORING
      );
      if (res?.success && res.data) {
        setData(res.data);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load rental monitoring data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const moderate = async (itemId: string, action: 'approve' | 'takedown') => {
    try {
      await apiClient.patch(API_ENDPOINTS.RENTALS.ADMIN_MODERATE(itemId), { action });
      toast.success(`Rental item ${action === 'approve' ? 'approved' : 'taken down'}`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Moderation action failed');
    }
  };

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout title="Boat & Equipment Rentals">
        <Head>
          <title>Rentals Monitoring | LTTMS Admin</title>
        </Head>

        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="text-lg font-bold text-lake-deep mb-4">Rental Equipment Listings ({data.items.length})</h2>
            {loading ? (
              <p className="text-sm text-text-muted">Loading...</p>
            ) : (
              <div className="space-y-3">
                {data.items.map((item) => (
                  <div key={item.itemId} className="p-3 rounded-lg border border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-lake-deep">{item.name}</span>
                        <Badge variant={item.status === 'active' ? 'success' : 'warning'}>{item.status}</Badge>
                      </div>
                      <p className="text-xs text-text-secondary">
                        {item.itemType} • {item.vendor?.businessName} • Capacity: {item.capacityPersons} • Life jackets: {item.lifeJacketsAvailable}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {item.status !== 'active' && (
                        <Button size="sm" onClick={() => moderate(item.itemId, 'approve')}>Approve</Button>
                      )}
                      {item.status === 'active' && (
                        <Button size="sm" variant="outline" onClick={() => moderate(item.itemId, 'takedown')}>Take Down</Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-6">
            <h2 className="text-lg font-bold text-lake-deep mb-4">Recent Rental Transactions ({data.rentals.length})</h2>
            <div className="space-y-2">
              {data.rentals.map((r) => (
                <div key={r.rentalId} className="p-3 rounded border border-border text-xs flex justify-between flex-wrap gap-2">
                  <span>
                    <strong>{r.item?.name}</strong> • Booking {r.booking?.bookingReference || r.bookingId}
                  </span>
                  <span>
                    Status: {r.booking?.status} • Deposit: {r.depositStatus}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </AdminLayout>
    </ProtectedRoute>
  );
}
