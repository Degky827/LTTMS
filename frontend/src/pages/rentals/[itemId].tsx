import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { PublicLayout } from '@/components/layouts/PublicLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useLanguage } from '@/contexts/LanguageContext';

export default function RentalDetailPage() {
  const router = useRouter();
  const { itemId } = router.query as { itemId: string };
  const { t } = useLanguage();

  const [item, setItem] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [guests, setGuests] = useState(1);
  const [startTime, setStartTime] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [pricingMode, setPricingMode] = useState<'hourly' | 'daily'>('hourly');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!itemId) return;
    setLoading(true);
    apiClient
      .get<{ success: boolean; data: any }>(API_ENDPOINTS.RENTALS.DETAIL(itemId))
      .then((res) => {
        if (res?.success) setItem(res.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [itemId]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiClient.post<{ success: boolean; data: any }>(
        API_ENDPOINTS.RENTALS.BOOK(itemId),
        { startTime, dueTime, guests, pricingMode }
      );
      if (res?.success && res.data?.booking?.id) {
        router.push(`/tourist/bookings/${res.data.booking.id}`);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to book rental item');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <Head>
        <title>{item?.name || 'Rental Detail'} | LTTMS</title>
      </Head>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {loading ? (
          <p className="text-sm text-text-muted">Loading rental item...</p>
        ) : !item ? (
          <Alert variant="danger">Rental item not found.</Alert>
        ) : (
          <>
            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h1 className="text-2xl font-bold text-lake-deep">{item.name}</h1>
                <Badge variant={item.motorised ? 'warning' : 'success'}>
                  {item.motorised ? 'Motorised' : 'Eco / Non-motorised'}
                </Badge>
              </div>
              <p className="text-sm text-text-secondary">
                {item.vendor?.businessName} • {item.vendor?.location}
              </p>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {t('auth.rentalEcoNote', 'Eco Tip: Non-motorised tankwas and kayaks produce zero fuel emissions and protect Lake Tana’s wetlands.')}
              </div>

              <div className="p-4 rounded-lg border border-border bg-surface-elevated space-y-1.5 text-xs">
                <h2 className="font-bold text-sm text-lake-deep">
                  {t('auth.rentalSafetyChecklist', 'Safety Checklist')}
                </h2>
                <p>• Capacity: {item.capacityPersons} person(s)</p>
                <p>• Life jackets available: {item.lifeJacketsAvailable} (1 per person required)</p>
                <p>• Operator required: {item.requiresOperator ? 'Yes (certified skipper)' : 'No'}</p>
                {item.vesselRegistrationNo && <p>• Vessel Reg #: {item.vesselRegistrationNo}</p>}
                <p>• Deposit: {item.depositBirr} ETB — {t('auth.rentalDepositNote', 'Deposit paid directly to vendor at handover')}</p>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="text-lg font-bold text-lake-deep mb-4">
                {t('auth.rentalBookNow', 'Reserve Equipment (15-min hold)')}
              </h2>
              {error && <Alert variant="danger" className="mb-3">{error}</Alert>}
              <form onSubmit={handleBook} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Start Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Due Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Group Size</label>
                  <input
                    type="number"
                    min={1}
                    max={item.capacityPersons}
                    required
                    value={guests}
                    onChange={(e) => setGuests(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Pricing Mode</label>
                  <select
                    value={pricingMode}
                    onChange={(e) => setPricingMode(e.target.value as 'hourly' | 'daily')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-border bg-surface text-sm"
                  >
                    <option value="hourly">Hourly ({item.pricePerHourBirr} ETB/hr)</option>
                    <option value="daily">Daily ({item.pricePerDayBirr} ETB/day)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit" isLoading={submitting} className="w-full min-h-[44px]">
                    {t('auth.rentalBookNow', 'Reserve Equipment (15-min hold)')}
                  </Button>
                </div>
              </form>
            </Card>
          </>
        )}
      </main>
    </PublicLayout>
  );
}
