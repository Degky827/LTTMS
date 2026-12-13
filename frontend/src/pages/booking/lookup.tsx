import React, { useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicLayout } from '@/components/layouts/PublicLayout'
import { bookingService } from '@/features/bookings/services/bookingService'
import { Booking } from '@/features/bookings/types'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardContent } from '@/components/ui/Card'
import { useLanguage } from '@/contexts/LanguageContext'
import { useToast } from '@/components/feedback/ToastProvider'

export default function GuestBookingLookupPage() {
  const router = useRouter()
  const { ref, token } = router.query
  const { language } = useLanguage()
  const isAm = language === 'am'
  const { addToast } = useToast()

  const [referenceInput, setReferenceInput] = useState('')
  const [contactInput, setContactInput] = useState('')
  const [booking, setBooking] = useState<Booking | null>(null)
  const [activeToken, setActiveToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!router.isReady) return
    const queryToken = typeof token === 'string' ? token : ''
    const queryRef = typeof ref === 'string' ? ref : ''
    if (queryRef) setReferenceInput(queryRef)

    if (queryToken) {
      setActiveToken(queryToken)
      setLoading(true)
      bookingService
        .lookupGuest({ token: queryToken, reference: queryRef || undefined })
        .then((res) => {
          setBooking(res.data)
          setError(null)
        })
        .catch((err: any) => {
          setError(err?.data?.message || err?.message || 'Booking not found')
        })
        .finally(() => setLoading(false))
    }
  }, [router.isReady, ref, token])

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!referenceInput.trim() || !contactInput.trim()) {
      setError(
        isAm
          ? 'እባክዎ የቦታ ማስያዣ መለያ ቁጥር እና ኢሜይል ወይም ስልክ ያስገቡ'
          : 'Please enter both your booking reference code and your email or phone number.'
      )
      return
    }

    try {
      setLoading(true)
      setError(null)
      const res = await bookingService.lookupGuest({
        reference: referenceInput.trim().toUpperCase(),
        contact: contactInput.trim(),
      })
      setBooking(res.data)
    } catch (err: any) {
      setBooking(null)
      setError(err?.data?.message || err?.message || 'No matching guest booking was found.')
    } finally {
      setLoading(false)
    }
  }

  const handleCancelBooking = async () => {
    if (!booking) return
    const bookingId = booking._id || (booking as any).id
    try {
      setCancelling(true)
      const res = await bookingService.cancelGuest(bookingId, {
        token: activeToken || undefined,
        reference: referenceInput.trim().toUpperCase() || booking.bookingReference,
        contact: contactInput.trim() || undefined,
        reason: 'Cancelled by guest',
      })
      setBooking(res.data)
      addToast({
        type: 'success',
        title: isAm ? 'ቦታ ማስያዝ ተሰርዟል' : 'Booking Cancelled',
        message: isAm
          ? 'ቦታ ማስያዝዎ ተሰርዟል እና ቦታው ተለቋል።'
          : 'Your reservation has been cancelled and the capacity has been released.',
      })
    } catch (err: any) {
      addToast({
        type: 'error',
        title: isAm ? 'ስህተት' : 'Cancellation Failed',
        message: err?.data?.message || err?.message || 'Unable to cancel this booking.',
      })
    } finally {
      setCancelling(false)
    }
  }

  const serviceObj = typeof booking?.service === 'object' ? booking.service : null
  const vendorObj = typeof booking?.vendor === 'object' ? booking.vendor : null
  const canCancel = booking && ['pending', 'confirmed'].includes(booking.status)

  return (
    <PublicLayout>
      <Head>
        <title>{isAm ? 'የእንግዳ ቦታ ማስያዝ መፈለጊያ' : 'Manage Guest Booking'} — LTTMS</title>
      </Head>

      <div className="min-h-screen bg-surface-muted/40 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold font-heading text-text-primary">
              {isAm ? 'የእንግዳ ቦታ ማስያዝን ይመልከቱ ወይም ይሰርዙ' : 'View or Cancel Your Guest Booking'}
            </h1>
            <p className="text-sm text-text-secondary">
              {isAm
                ? 'የቦታ ማስያዣ መለያ ቁጥርዎን እና ኢሜይልዎን ወይም ስልክ ቁጥርዎን ያስገቡ።'
                : 'Enter your booking reference code and the email or phone number used at checkout.'}
            </p>
          </div>

          {!activeToken && (
            <Card bordered className="bg-white">
              <CardContent className="p-6">
                <form onSubmit={handleLookup} className="space-y-4">
                  <div>
                    <label
                      htmlFor="booking-ref"
                      className="block text-xs font-bold uppercase tracking-wider text-text-secondary mb-1.5"
                    >
                      {isAm ? 'የቦታ ማስያዣ መለያ ቁጥር' : 'Booking Reference'}
                    </label>
                    <input
                      id="booking-ref"
                      type="text"
                      value={referenceInput}
                      onChange={(e) => setReferenceInput(e.target.value)}
                      placeholder="LTTMS-BK-2026-XXXXXX"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-surface-border bg-surface-muted text-sm text-text-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="booking-contact"
                      className="block text-xs font-bold uppercase tracking-wider text-text-secondary mb-1.5"
                    >
                      {isAm ? 'ኢሜይል ወይም ስልክ ቁጥር' : 'Email or Phone Number'}
                    </label>
                    <input
                      id="booking-contact"
                      type="text"
                      value={contactInput}
                      onChange={(e) => setContactInput(e.target.value)}
                      placeholder="guest@example.com or +251 9..."
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-surface-border bg-surface-muted text-sm text-text-primary"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    isLoading={loading}
                    className="min-h-[44px] font-bold"
                  >
                    {isAm ? 'ቦታ ማስያዝን ፈልግ' : 'Find Booking'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm text-center">
              {error}
            </div>
          )}

          {booking && (
            <Card bordered className="bg-white shadow-card">
              <CardContent className="p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-border pb-4">
                  <div>
                    <span className="text-xs text-text-muted block">
                      {isAm ? 'መለያ ቁጥር' : 'Booking Reference'}
                    </span>
                    <span className="font-mono text-base font-bold text-lake">
                      {booking.bookingReference}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        booking.status === 'cancelled'
                          ? 'danger'
                          : booking.status === 'confirmed'
                            ? 'success'
                            : 'warning'
                      }
                      size="sm"
                      className="capitalize"
                    >
                      {booking.status}
                    </Badge>
                    <Badge
                      variant={booking.paymentStatus === 'paid' ? 'success' : 'warning'}
                      size="sm"
                      className="capitalize"
                    >
                      {booking.paymentStatus}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  <h2 className="text-lg font-bold text-text-primary font-heading">
                    {booking.serviceTitleSnapshot || serviceObj?.title || 'Lake Tana Experience'}
                  </h2>
                  {vendorObj && (
                    <p className="text-xs text-text-secondary">
                      {isAm ? 'አቅራቢ፦' : 'Operator:'} <strong>{vendorObj.businessName}</strong>
                    </p>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 text-xs">
                    <div className="p-3 rounded-xl bg-surface-muted">
                      <span className="text-text-muted block">{isAm ? 'ቀን' : 'Date'}</span>
                      <span className="font-semibold text-text-primary">
                        {new Date(booking.date).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-muted">
                      <span className="text-text-muted block">{isAm ? 'ተጓዦች' : 'Guests'}</span>
                      <span className="font-semibold text-text-primary">{booking.guests}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-muted">
                      <span className="text-text-muted block">{isAm ? 'ጠቅላላ ዋጋ' : 'Total'}</span>
                      <span className="font-semibold text-text-primary">
                        {Number(booking.totalAmount).toLocaleString()} {booking.currency || 'ETB'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  {booking.paymentStatus !== 'paid' && booking.status !== 'cancelled' && activeToken && (
                    <Link
                      href={`/checkout/${booking._id || (booking as any).id}?guestToken=${encodeURIComponent(activeToken)}`}
                      className="flex-1"
                    >
                      <Button variant="primary" fullWidth className="min-h-[44px] font-bold">
                        {isAm ? 'ክፍያ ይፈጽሙ' : 'Complete Payment'}
                      </Button>
                    </Link>
                  )}
                  {canCancel && (
                    <Button
                      type="button"
                      variant="danger"
                      fullWidth
                      isLoading={cancelling}
                      onClick={handleCancelBooking}
                      className="min-h-[44px] font-bold flex-1"
                    >
                      {isAm ? 'ቦታ ማስያዝን ሰርዝ' : 'Cancel Booking'}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </PublicLayout>
  )
}
