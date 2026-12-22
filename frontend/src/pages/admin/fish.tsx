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

export default function AdminFishMarketPage() {
  const { toast } = useToast();
  const [overview, setOverview] = useState<any>(null);
  const [species, setSpecies] = useState('');
  const [reason, setReason] = useState('');

  const loadOverview = async () => {
    try {
      const res = await apiClient.get<{ success: boolean; data: any }>(API_ENDPOINTS.FISH.ADMIN_OVERVIEW);
      if (res?.success) setOverview(res.data);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load fish market overview');
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const addBlocklist = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post(API_ENDPOINTS.FISH.ADMIN_BLOCKLIST, { species, reason, isActive: true });
      toast.success('Species added to blocklist');
      setSpecies('');
      setReason('');
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update blocklist');
    }
  };

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout title="Fish Market & Fraud Monitoring">
        <Head>
          <title>Fish Market Admin | LTTMS</title>
        </Head>

        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-4">
              <p className="text-xs text-text-muted">Active Fishers</p>
              <p className="text-2xl font-bold text-lake-deep">{overview?.reports?.activeFishersCount ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-text-muted">Kg Sold (By Species)</p>
              <p className="text-xs font-mono mt-1">
                {overview?.reports?.kgSoldBySpecies && Object.keys(overview.reports.kgSoldBySpecies).length > 0
                  ? Object.entries(overview.reports.kgSoldBySpecies)
                      .map(([k, v]) => `${k}: ${v} kg`)
                      .join(' · ')
                  : 'No sales yet'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-text-muted">Avg Price (ETB/kg)</p>
              <p className="text-xs font-mono mt-1">
                {overview?.reports?.averagePriceBySpecies && Object.keys(overview.reports.averagePriceBySpecies).length > 0
                  ? Object.entries(overview.reports.averagePriceBySpecies)
                      .map(([k, v]) => `${k}: ${v} ETB`)
                      .join(' · ')
                  : 'No sales yet'}
              </p>
            </Card>
          </div>

          <Card className="p-6">
            <h2 className="text-lg font-bold text-lake-deep mb-3">Protected / Blocked Species</h2>
            <form onSubmit={addBlocklist} className="flex flex-col sm:flex-row gap-2 mb-4">
              <input
                type="text"
                required
                placeholder="Species name"
                value={species}
                onChange={(e) => setSpecies(e.target.value)}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="text"
                placeholder="Reason (e.g. Endangered Lake Tana Labeobarbus)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <Button type="submit" className="min-h-[44px]">Block Species</Button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(overview?.blocklist || []).map((b: any) => (
                <Badge key={b.id} variant={b.isActive ? 'danger' : 'default'}>
                  {b.species} {b.reason ? `(${b.reason})` : ''}
                </Badge>
              ))}
            </div>
          </Card>

          <Card className="p-6">
            <h2 className="text-lg font-bold text-lake-deep mb-3">
              Rule-Based Fraud Flags ({overview?.fraudFlags?.length || 0})
            </h2>
            {(overview?.fraudFlags || []).length === 0 ? (
              <p className="text-xs text-text-muted">No fraud flags triggered.</p>
            ) : (
              <div className="space-y-2">
                {overview.fraudFlags.map((f: any, idx: number) => (
                  <div key={idx} className="p-3 rounded border border-red-200 bg-red-50 text-xs">
                    <strong>{f.type}</strong> — {f.targetType} {f.targetId}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </AdminLayout>
    </ProtectedRoute>
  );
}
