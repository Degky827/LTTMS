import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminOverviewStats, AuditLogEntry, AdminApiResponse } from '../types'

function normalizeOverview(raw: any): AdminOverviewStats {
  if (!raw || typeof raw !== 'object') {
    return {
      touristCount: 0,
      totalVendors: 0,
      approvedVendors: 0,
      pendingVendors: 0,
      suspendedVendors: 0,
      activeServices: 0,
      totalServices: 0,
      totalBookings: 0,
      bookingStatusBreakdown: {},
      totalGrossVolume: 0,
      totalCommissions: 0,
      totalVendorEarnings: 0,
      pendingSettlementsAmount: 0,
      pendingSettlementsCount: 0,
      pendingRefundsCount: 0,
      openTicketsCount: 0,
      totalTicketsCount: 0,
      totalReviewsCount: 0,
      flaggedReviewsCount: 0,
      destinationsCount: 0,
      categoriesCount: 0,
      pendingEcoBadgesCount: 0,
      pendingPrivacyRequestsCount: 0,
      suspendedUsersCount: 0,
    }
  }

  // Handle already-flat shape if ever returned
  if (typeof raw.touristCount === 'number') {
    return raw as AdminOverviewStats
  }

  const bookings = raw.bookings || {}
  const vendors = raw.vendors || {}
  const services = raw.services || {}
  const financials = raw.financials || {}
  const actionItems = raw.actionItems || {}

  return {
    touristCount: Number(raw.tourists?.total || 0),
    totalVendors: Number(vendors.total || 0),
    approvedVendors: Number(vendors.approved || 0),
    pendingVendors: Number(actionItems.pendingVendors ?? vendors.pending ?? 0),
    suspendedVendors: Number(vendors.suspended || 0),
    activeServices: Number(services.active ?? services.total ?? 0),
    totalServices: Number(services.total || 0),
    totalBookings: Number(bookings.total || 0),
    bookingStatusBreakdown: {
      pending: Number(bookings.pending || 0),
      confirmed: Number(bookings.confirmed || 0),
      completed: Number(bookings.completed || 0),
      cancelled: Number(bookings.cancelled || 0),
    },
    totalGrossVolume: Number(financials.grossVolume || 0),
    totalCommissions: Number(financials.platformCommission || 0),
    totalVendorEarnings: Number(financials.vendorEarning || 0),
    pendingSettlementsAmount: Number(financials.pendingSettlementsAmount || 0),
    pendingSettlementsCount: Number(financials.pendingSettlementsCount || 0),
    pendingRefundsCount: Number(actionItems.pendingRefunds || 0),
    openTicketsCount: Number(actionItems.openTickets || 0),
    totalTicketsCount: Number(actionItems.openTickets || 0),
    totalReviewsCount: Number(actionItems.totalReviews || 0),
    flaggedReviewsCount: Number(actionItems.pendingReviews || 0),
    destinationsCount: Number(raw.destinations?.total || 0),
    categoriesCount: Number(raw.categories?.total || 0),
    pendingEcoBadgesCount: Number(actionItems.pendingEcoBadges || 0),
    pendingPrivacyRequestsCount: Number(actionItems.pendingPrivacyRequests || 0),
    suspendedUsersCount: Number(actionItems.suspendedUsers || 0),
  }
}

function normalizeAuditLog(item: any): AuditLogEntry {
  return {
    _id: String(item._id || item.id || ''),
    action: String(item.action || ''),
    actor: item.actor
      ? {
          _id: String(item.actor._id || item.actor.id || ''),
          name: String(item.actor.name || 'System'),
          email: String(item.actor.email || ''),
          role: String(item.actor.role || 'system'),
        }
      : undefined,
    targetEntity: item.targetEntity || item.targetType || undefined,
    targetId: item.targetId || undefined,
    details: item.details || item.metadata || undefined,
    ipAddress: item.ipAddress || undefined,
    timestamp: String(item.timestamp || item.createdAt || new Date().toISOString()),
  }
}

export const adminDashboardService = {
  getOverview: async () => {
    const res: any = await apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.OVERVIEW)
    return {
      ...res,
      data: normalizeOverview(res?.data),
    } as AdminApiResponse<AdminOverviewStats>
  },

  getStats: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.STATS)
  },

  getBookingsAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.BOOKINGS_ANALYSIS)
  },

  getRevenueAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REVENUE_ANALYSIS)
  },

  getVendorsAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.VENDORS_ANALYSIS)
  },

  getTouristsAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.TOURISTS_ANALYSIS)
  },

  getServicesAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.SERVICES_ANALYSIS)
  },

  getReviewsAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REVIEWS_ANALYSIS)
  },

  getRefundsAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REFUNDS_ANALYSIS)
  },

  getSupportAnalysis: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.SUPPORT_ANALYSIS)
  },

  getRecentActivity: async () => {
    const res: any = await apiClient.get<AdminApiResponse<any[]>>(API_ENDPOINTS.ADMIN.RECENT_ACTIVITY)
    const list = Array.isArray(res?.data) ? res.data.map(normalizeAuditLog) : []
    return {
      ...res,
      data: list,
    } as AdminApiResponse<AuditLogEntry[]>
  },
}
