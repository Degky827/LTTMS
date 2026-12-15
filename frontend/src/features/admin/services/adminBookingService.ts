import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminBooking, AdminApiResponse } from '../types'

export interface BookingQueryParams {
  status?: string
  vendor?: string
  service?: string
  user?: string
  reference?: string
  startDate?: string
  endDate?: string
  page?: number
  limit?: number
}

function normalizeBooking(b: any): AdminBooking {
  if (!b || typeof b !== 'object') return b
  return {
    ...b,
    _id: String(b._id || b.id || ''),
    user: b.user ? { ...b.user, _id: String(b.user._id || b.user.id || '') } : b.user,
    vendor: b.vendor ? { ...b.vendor, _id: String(b.vendor._id || b.vendor.id || '') } : b.vendor,
    service: b.service ? { ...b.service, _id: String(b.service._id || b.service.id || '') } : b.service,
  }
}

export const adminBookingService = {
  getBookings: async (params?: BookingQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminBooking[]>>(API_ENDPOINTS.ADMIN.BOOKINGS, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeBooking) : [],
    } as AdminApiResponse<AdminBooking[]>
  },

  getBookingById: async (id: string) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminBooking>>(API_ENDPOINTS.ADMIN.BOOKING_BY_ID(id))
    return {
      ...res,
      data: res?.data ? normalizeBooking(res.data) : res?.data,
    } as AdminApiResponse<AdminBooking>
  },

  cancelBooking: async (id: string, reason?: string) => {
    return apiClient.patch<AdminApiResponse<AdminBooking>>(API_ENDPOINTS.ADMIN.BOOKING_CANCEL(id), { reason })
  },

  updateBookingStatus: async (id: string, status: string, reason?: string) => {
    return apiClient.patch<AdminApiResponse<AdminBooking>>(API_ENDPOINTS.ADMIN.BOOKING_STATUS(id), {
      status,
      reason,
    })
  },

  overrideBooking: async (id: string, status: string, paymentStatus?: string) => {
    return apiClient.put<AdminApiResponse<AdminBooking>>(API_ENDPOINTS.ADMIN.BOOKING_OVERRIDE(id), {
      status,
      paymentStatus,
    })
  },

  getBookingStatistics: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.BOOKING_STATISTICS)
  },
}
