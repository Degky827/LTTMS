import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminRefundRequest, AdminApiResponse } from '../types'

export interface RefundQueryParams {
  status?: string
  vendorId?: string
  page?: number
  limit?: number
}

function normalizeRefund(r: any): AdminRefundRequest {
  if (!r || typeof r !== 'object') return r
  return {
    ...r,
    _id: String(r._id || r.id || ''),
    user: r.user ? { ...r.user, _id: String(r.user._id || r.user.id || '') } : r.user,
    vendor: r.vendor ? { ...r.vendor, _id: String(r.vendor._id || r.vendor.id || '') } : r.vendor,
    booking: r.booking ? { ...r.booking, _id: String(r.booking._id || r.booking.id || '') } : r.booking,
  }
}

export const adminRefundService = {
  getRefunds: async (params?: RefundQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminRefundRequest[]>>(API_ENDPOINTS.ADMIN.REFUNDS, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeRefund) : [],
    } as AdminApiResponse<AdminRefundRequest[]>
  },

  getRefundDetail: async (refundId: string) => {
    const res: any = await apiClient.get<AdminApiResponse<{ refund: AdminRefundRequest; payment: any }>>(
      API_ENDPOINTS.ADMIN.REFUND_BY_ID(refundId)
    )
    if (res?.data?.refund) {
      res.data.refund = normalizeRefund(res.data.refund)
    }
    return res
  },

  approveRefund: async (refundId: string, adminNote?: string) => {
    return apiClient.patch<AdminApiResponse<AdminRefundRequest>>(API_ENDPOINTS.ADMIN.REFUND_APPROVE(refundId), {
      adminNote,
    })
  },

  rejectRefund: async (refundId: string, reason: string) => {
    return apiClient.patch<AdminApiResponse<AdminRefundRequest>>(API_ENDPOINTS.ADMIN.REFUND_REJECT(refundId), {
      reason,
    })
  },

  retryRefund: async (refundId: string) => {
    return apiClient.post<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REFUND_RETRY(refundId))
  },

  processRefund: async (refundId: string) => {
    return apiClient.post<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REFUND_PROCESS(refundId))
  },
}
