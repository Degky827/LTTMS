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
import { compressImageForUpload } from '@/lib/offline/imageCompress';

export default function VendorRentalsPage() {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    itemType: 'tankwa',
    name: '',
    capacityPersons: 4,
    motorised: false,
    requiresOperator: false,
    pricePerHourBirr: 250,
    pricePerDayBirr: 1200,
    depositBirr: 500,
    lifeJacketsAvailable: 4,
    vesselRegistrationNo: '',
    status: 'draft'
  });

  const loadMine = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<{ success: boolean; data: any[] }>(API_ENDPOINTS.RENTALS.VENDOR_MINE);
      if (res?.success && Array.isArray(res.data)) {
        setItems(res.data);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load rentals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMine();
  }, []);

  const handlePhotoCheck = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageForUpload(file);
      toast.success(`Photo compressed (${Math.round(compressed.sizeBytes / 1024)} KB)`);
    } catch {
      // ignore in headless browsers
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiClient.post<{ success: boolean }>(API_ENDPOINTS.RENTALS.LIST, form);
      if (res?.success) {
        toast.success('Rental item saved');
        setForm((p) => ({ ...p, name: '' }));
        await loadMine();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create rental item');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (item: any) => {
    const nextStatus = item.status === 'active' ? 'draft' : 'active';
    try {
      await apiClient.patch(API_ENDPOINTS.RENTALS.DETAIL(item.itemId), { status: nextStatus });
      toast.success(nextStatus === 'active' ? 'Rental published to marketplace' : 'Rental moved to draft');
      await loadMine();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update rental status');
    }
  };

  const handleHandover = async (rentalId: string) => {
    try {
      await apiClient.post(API_ENDPOINTS.RENTALS.HANDOVER(rentalId), {
        conditionOut: 'good',
        depositReceived: true
      });
      toast.success('Handover recorded');
      await loadMine();
    } catch (err: any) {
      toast.error(err?.message || 'Handover failed');
    }
  };

  const handleReturn = async (rentalId: string, depositStatus: 'returned' | 'deducted') => {
    try {
      await apiClient.post(API_ENDPOINTS.RENTALS.RETURN(rentalId), {
        conditionIn: depositStatus === 'returned' ? 'good' : 'damaged',
        depositStatus
      });
      toast.success(`Return recorded (${depositStatus})`);
      await loadMine();
    } catch (err: any) {
      toast.error(err?.message || 'Return failed');
    }
  };

  return (
    <ProtectedRoute allowedRoles={['vendor', 'admin']}>
      <VendorLayout>
        <Head>
          <title>Manage Rental Equipment | LTTMS Vendor</title>
        </Head>

        <div className="space-y-6">
          <Card className="p-6">
            <h1 className="text-xl font-bold text-lake-deep mb-4">Add Rental Equipment</h1>
            <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <select
                value={form.itemType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const isMotor = nextType === 'motor_boat';
                  setForm((p) => ({ ...p, itemType: nextType, motorised: isMotor, requiresOperator: isMotor }));
                }}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              >
                <option value="tankwa">Tankwa (Papyrus Boat)</option>
                <option value="motor_boat">Motor Boat</option>
                <option value="kayak">Kayak</option>
                <option value="life_jacket">Life Jacket</option>
                <option value="fishing_gear">Fishing Gear</option>
              </select>
              <input
                type="text"
                required
                placeholder="Equipment Name *"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="number"
                min={1}
                placeholder="Capacity (persons)"
                value={form.capacityPersons}
                onChange={(e) => setForm((p) => ({ ...p, capacityPersons: Number(e.target.value) }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="number"
                min={0}
                placeholder="Price / hour (ETB)"
                value={form.pricePerHourBirr}
                onChange={(e) => setForm((p) => ({ ...p, pricePerHourBirr: Number(e.target.value) }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="number"
                min={0}
                placeholder="Deposit (ETB)"
                value={form.depositBirr}
                onChange={(e) => setForm((p) => ({ ...p, depositBirr: Number(e.target.value) }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="number"
                min={0}
                placeholder="Life Jackets Available"
                value={form.lifeJacketsAvailable}
                onChange={(e) => setForm((p) => ({ ...p, lifeJacketsAvailable: Number(e.target.value) }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="text"
                placeholder="Vessel Registration #"
                value={form.vesselRegistrationNo}
                onChange={(e) => setForm((p) => ({ ...p, vesselRegistrationNo: e.target.value }))}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handlePhotoCheck(e.target.files?.[0])}
                className="min-h-[44px] px-2 py-2 rounded-lg border border-border bg-surface text-xs"
              />
              <Button type="submit" isLoading={saving} className="min-h-[44px]">
                Save Equipment
              </Button>
            </form>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="text-lg font-bold text-lake-deep">My Rental Equipment & Bookings</h2>
            {loading ? (
              <p className="text-sm text-text-muted">Loading...</p>
            ) : items.length === 0 ? (
              <p className="text-sm text-text-muted">No rental equipment added yet.</p>
            ) : (
              items.map((item) => (
                <div key={item.itemId} className="p-4 rounded-lg border border-border space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <span className="font-bold text-lake-deep">{item.name}</span>
                      <span className="ml-2 text-xs text-text-muted">({item.itemType})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={item.status === 'active' ? 'success' : 'warning'}>{item.status}</Badge>
                      <Button
                        size="sm"
                        variant={item.status === 'active' ? 'outline' : 'primary'}
                        onClick={() => handleTogglePublish(item)}
                      >
                        {item.status === 'active' ? 'Unpublish' : 'Publish'}
                      </Button>
                    </div>
                  </div>
                  {(item.rentals || []).map((r: any) => (
                    <div key={r.rentalId} className="p-3 rounded bg-surface-elevated text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          Booking {r.booking?.bookingReference || r.bookingId} • {r.booking?.guests} person(s)
                        </p>
                        <p className="text-text-secondary">
                          Deposit: {r.depositStatus} • Out: {r.handedOverAt ? 'Yes' : 'No'} • Returned: {r.returnedAt ? 'Yes' : 'No'}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {!r.handedOverAt && (
                          <Button size="sm" onClick={() => handleHandover(r.rentalId)}>
                            {t('auth.rentalHandover', 'Record Handover')}
                          </Button>
                        )}
                        {r.handedOverAt && !r.returnedAt && (
                          <>
                            <Button size="sm" onClick={() => handleReturn(r.rentalId, 'returned')}>
                              {t('auth.rentalReturn', 'Return (Refund Deposit)')}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => handleReturn(r.rentalId, 'deducted')}>
                              Deduct Deposit
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))
            )}
          </Card>
        </div>
      </VendorLayout>
    </ProtectedRoute>
  );
}
