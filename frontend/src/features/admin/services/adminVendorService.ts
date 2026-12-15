import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminVendor, AdminVendorStatusPayload, AdminApiResponse } from '../types'

export interface VendorQueryParams {
  status?: string
  search?: string
  page?: number
  limit?: number
}

function normalizeVendor(v: any): AdminVendor {
  if (!v || typeof v !== 'object') return v
  const id = String(v._id || v.id || '')
  return {
    ...v,
    _id: id,
    id,
    status: v.status || v.verificationStatus || 'pending',
    user: v.user ? { ...v.user, _id: String(v.user._id || v.user.id || '') } : v.user,
  }
}

export const adminVendorService = {
  getVendors: async (params?: VendorQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminVendor[]>>(API_ENDPOINTS.ADMIN.VENDORS, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeVendor) : [],
    } as AdminApiResponse<AdminVendor[]>
  },

  getVendorDetail: async (id: string) => {
    const res: any = await apiClient.get<AdminApiResponse<{
      vendor: AdminVendor
      services: any[]
      bookings: any[]
      totalRevenue: number
      avgRating: number
      totalBookings: number
    }>>(API_ENDPOINTS.ADMIN.VENDOR_BY_ID(id))
    if (res?.data?.vendor) {
      res.data.vendor = normalizeVendor(res.data.vendor)
    }
    return res
  },

  updateVendorStatus: async (id: string, data: AdminVendorStatusPayload) => {
    return apiClient.put<AdminApiResponse<AdminVendor>>(API_ENDPOINTS.ADMIN.UPDATE_VENDOR_STATUS(id), data)
  },

  verifyEcoBadge: async (id: string, ecoCertification: boolean) => {
    return apiClient.put<AdminApiResponse<AdminVendor>>(API_ENDPOINTS.ADMIN.UPDATE_VENDOR_ECO_BADGE(id), {
      ecoCertification,
    })
  },
}
