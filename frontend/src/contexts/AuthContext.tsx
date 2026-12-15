import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { User, UserRole } from '@/types/user'
import { PERMISSIONS, Permission, hasPermission as checkPermission } from '@/lib/auth/permissions'
import { clearSwCaches } from '@/lib/offline/swCache'
import {
  connectSocket,
  disconnectSocket,
  joinUserRoom,
  joinVendorRoom,
  joinAdminRoom,
} from '@/lib/socket'

export interface LoginCredentials {
  email: string
  password: string
  rememberMe?: boolean
}

export interface RegisterCredentials {
  name: string
  email: string
  password: string
  phone?: string
  role?: 'tourist' | 'vendor'
  businessName?: string
  businessType?: string
  location?: string
  businessDesc?: string
  contactLanguage?: 'en' | 'am'
  tradeLicenseNumber?: string
  tourismLicenseNumber?: string
  smsNumber?: string
  telegramChatId?: string
  preferredLanguage?: 'en' | 'am'
  consentAccepted?: boolean
  consentNoticeVersion?: string
}

export interface AuthContextType {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  loading: boolean
  sessionExpired: boolean
  clearSessionExpired: () => void
  role: UserRole | null
  login: (
    emailOrCredentials: string | LoginCredentials,
    password?: string,
    rememberMe?: boolean
  ) => Promise<{ requiresTwoFactor?: boolean; twoFactorToken?: string; user?: User }>
  register: (credentials: RegisterCredentials) => Promise<{ user?: User; requiresVerification?: boolean }>
  logout: () => Promise<void>
  refreshSession: () => Promise<void>
  updateUser: (data: Partial<User>) => void
  hasPermission: (permission: Permission) => boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)

  const setupRealtime = useCallback((currentUser: User) => {
    try {
      connectSocket()
      const uId = currentUser.id || currentUser._id
      if (uId) {
        joinUserRoom(uId)
      }
      if (currentUser.role === 'vendor' && currentUser.vendorProfileId) {
        joinVendorRoom(currentUser.vendorProfileId)
      }
      if (currentUser.role === 'admin' || currentUser.role === 'super_admin') {
        joinAdminRoom()
      }
    } catch (err) {
      console.warn('[Realtime] Socket connection error:', err)
    }
  }, [])

  const loadUser = useCallback(async () => {
    try {
      if (typeof window === 'undefined') return

      // Clean up any legacy token keys from localStorage (cookie-only auth)
      localStorage.removeItem('token')
      localStorage.removeItem('refreshToken')

      // Fetch fresh profile from API using httpOnly cookies
      const res = await apiClient.get<any>(API_ENDPOINTS.AUTH.ME)
      const userData: User = res.data?.user || res.data || res.user

      if (userData && userData.isVerified !== false) {
        userData.id = userData.id || userData._id || ''
        setUser(userData)
        setSessionExpired(false)
        setupRealtime(userData)
        if (userData.id) {
          import('@/lib/offline/kycStore')
            .then(({ kycOfflineStore }) => kycOfflineStore.ensureActiveUser(userData.id!))
            .catch(() => {})
        }
      } else {
        disconnectSocket()
        setUser(null)
      }
    } catch {
      disconnectSocket()
      setUser(null)
    } finally {
      setIsLoading(false)
    }
  }, [setupRealtime])

  useEffect(() => {
    import('@/lib/offline/kycStore')
      .then(({ kycOfflineStore }) => kycOfflineStore.purgeStaleOnAppStart())
      .catch(() => {})
    loadUser()

    const handleSessionExpired = () => {
      disconnectSocket()
      setUser(null)
      setSessionExpired(true)
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/vendor/onboarding')) {
        import('@/lib/offline/kycStore')
          .then(({ kycOfflineStore }) => kycOfflineStore.clearDraftsOnLogout())
          .catch(() => {})
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('lttms:auth:session_expired', handleSessionExpired)
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('lttms:auth:session_expired', handleSessionExpired)
      }
    }
  }, [loadUser])

  const login = async (
    emailOrCredentials: string | LoginCredentials,
    passwordParam?: string,
    rememberMeParam?: boolean
  ) => {
    setIsLoading(true)
    try {
      const payload: LoginCredentials =
        typeof emailOrCredentials === 'string'
          ? { email: emailOrCredentials, password: passwordParam || '', rememberMe: rememberMeParam }
          : emailOrCredentials

      const res = await apiClient.post<any>(API_ENDPOINTS.AUTH.LOGIN, payload, {
        headers: { 'x-cookie-auth': 'true' },
      })

      if (res.requiresTwoFactor) {
        setIsLoading(false)
        return {
          requiresTwoFactor: true,
          twoFactorToken: res.twoFactorToken,
        }
      }

      const userData: User = res.user || res.data?.user

      if (userData) {
        userData.id = userData.id || userData._id || ''
      }

      setUser(userData)
      setSessionExpired(false)

      if (userData) {
        setupRealtime(userData)
      }

      return { requiresTwoFactor: false, user: userData }
    } finally {
      setIsLoading(false)
    }
  }

  const register = async (credentials: RegisterCredentials) => {
    setIsLoading(true)
    try {
      const res = await apiClient.post<any>(API_ENDPOINTS.AUTH.REGISTER, credentials)

      // After registration, user needs to verify email before logging in
      // Don't set tokens or user state - show verification message instead
      const userData: User | undefined = res.user || res.data?.user

      return {
        user: userData,
        requiresVerification: res.requiresVerification !== false, // Default to true
      }
    } finally {
      setIsLoading(false)
    }
  }

  const logout = async () => {
    setIsLoading(true)
    try {
      await apiClient.post(API_ENDPOINTS.AUTH.LOGOUT).catch(() => {})
    } finally {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('token')
        localStorage.removeItem('refreshToken')
        localStorage.removeItem('user')
      }
      await clearSwCaches().catch(() => {})
      await import('@/lib/offline/kycStore')
        .then(({ kycOfflineStore }) => kycOfflineStore.clearDraftsOnLogout())
        .catch(() => {})
      disconnectSocket()
      setUser(null)
      setIsLoading(false)
    }
  }

  const refreshSession = async () => {
    try {
      await apiClient.post<any>(
        API_ENDPOINTS.AUTH.REFRESH,
        {},
        { headers: { 'x-cookie-auth': 'true' } }
      )

      await loadUser()
    } catch (err) {
      await logout()
      throw err
    }
  }

  const updateUser = (data: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return null
      return { ...prev, ...data }
    })
  }

  const hasPermission = (permission: Permission): boolean => {
    return checkPermission(user, permission)
  }

  return (
    <AuthContext.Provider
      value={{
        user: user && user.isVerified !== false ? user : null,
        isAuthenticated: Boolean(user && user.isVerified !== false),
        isLoading,
        loading: isLoading,
        sessionExpired,
        clearSessionExpired: () => setSessionExpired(false),
        role: user?.role || null,
        login,
        register,
        logout,
        refreshSession,
        updateUser,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

// Re-export permissions for quick access
export { PERMISSIONS }
