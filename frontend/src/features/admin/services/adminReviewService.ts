import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminReview, AdminApiResponse } from '../types'

export interface ReviewQueryParams {
  status?: string
  flagged?: string
  page?: number
  limit?: number
}

function normalizeReview(r: any): AdminReview {
  if (!r || typeof r !== 'object') return r
  return {
    ...r,
    _id: String(r._id || r.id || ''),
    user: r.user ? { ...r.user, _id: String(r.user._id || r.user.id || '') } : r.user,
    service: r.service
      ? {
          ...r.service,
          _id: String(r.service._id || r.service.id || ''),
          vendor: r.service.vendor
            ? { ...r.service.vendor, _id: String(r.service.vendor._id || r.service.vendor.id || '') }
            : r.service.vendor,
        }
      : r.service,
  }
}

export const adminReviewService = {
  getReviews: async (params?: ReviewQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminReview[]>>(API_ENDPOINTS.ADMIN.REVIEWS, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeReview) : [],
    } as AdminApiResponse<AdminReview[]>
  },

  moderateReview: async (
    reviewId: string,
    data: {
      action: 'approve' | 'reject' | 'hide' | 'restore' | 'flag'
      reason?: string
    }
  ) => {
    return apiClient.patch<AdminApiResponse<AdminReview>>(API_ENDPOINTS.ADMIN.REVIEW_MODERATE(reviewId), data)
  },

  getReviewReports: async (reviewId: string) => {
    return apiClient.get<AdminApiResponse<any[]>>(API_ENDPOINTS.ADMIN.REVIEW_REPORTS(reviewId))
  },

  deleteReview: async (reviewId: string) => {
    return apiClient.delete<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REVIEW_DELETE(reviewId))
  },
}
