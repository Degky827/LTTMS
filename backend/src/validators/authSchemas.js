const { z } = require('zod');
const { isCommonPassword } = require('../utils/passwordPolicy');

const PILOT_VENDOR_CATEGORIES = [
  'eco_lodge',
  'boat_tour',
  'monastery_cultural',
  'nature_bird_walk'
];

const TOURISM_LICENSE_REQUIRED_CATEGORIES = new Set([
  'eco_lodge',
  'boat_tour',
  'monastery_cultural'
]);

const registerSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters'),
    email: z.string().email('Invalid email format'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .refine((val) => !isCommonPassword(val), 'Please choose a less common password'),
    phone: z.string().optional(),
    preferredLanguage: z.enum(['en', 'am']).optional(),
    consentAccepted: z.literal(true, {
      errorMap: () => ({ message: 'Consent to the Terms and Privacy Notice is required' })
    }),
    consentNoticeVersion: z.string().max(40).optional(),
    role: z.enum(['tourist', 'vendor']).optional(),
    businessName: z.string().min(2, 'Business name must be at least 2 characters').optional(),
    businessType: z.enum(PILOT_VENDOR_CATEGORIES).optional(),
    location: z.string().optional(),
    businessDesc: z.string().max(1000).optional(),
    contactLanguage: z.enum(['en', 'am']).optional(),
    tradeLicenseNumber: z.string().max(100).optional(),
    tourismLicenseNumber: z.string().max(100).optional(),
    smsNumber: z.string().max(30).optional(),
    telegramChatId: z.string().max(64).optional()
  }).strict().superRefine((data, ctx) => {
    if (data.role !== 'vendor') return;

    if (!data.businessType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['businessType'],
        message: 'Business category is required for vendor registration'
      });
    }
    if (!data.tradeLicenseNumber || !data.tradeLicenseNumber.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tradeLicenseNumber'],
        message: 'Trade licence number is required'
      });
    }
    if (
      data.businessType &&
      TOURISM_LICENSE_REQUIRED_CATEGORIES.has(data.businessType) &&
      (!data.tourismLicenseNumber || !data.tourismLicenseNumber.trim())
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tourismLicenseNumber'],
        message: 'Tourism licence number is required for this category'
      });
    }
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email format'),
    password: z.string().min(1, 'Password is required'),
    rememberMe: z.boolean().optional()
  }).strict(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const refreshSchema = z.object({
  body: z.object({
    refreshToken: z.string().optional()
  }).strict().optional(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const updateProfileSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters').max(100).optional(),
    phone: z.string().max(20).optional().nullable(),
    bio: z.string().max(500).optional().nullable(),
    languagePreference: z.enum(['en', 'am']).optional(),
    avatar: z.string().optional().nullable()
  }).strict(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const resendVerificationSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email format').optional()
  }).strict().optional(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email format')
  }).strict(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const resetPasswordSchema = z.object({
  body: z.object({
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .refine((val) => !isCommonPassword(val), 'Please choose a less common password')
  }).strict(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .refine((val) => !isCommonPassword(val), 'Please choose a less common password')
  }).strict(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const twoFactorSchema = z.object({
  body: z.object({
    twoFactorToken: z.string().min(1, '2FA token is required'),
    code: z.string().min(6, 'Code must be 6 digits').max(6)
  }).strict(),
  params: z.object({}).optional(),
  query: z.object({}).optional()
});

const adminUserStatusSchema = z.object({
  body: z.object({
    isActive: z.boolean().optional(),
    isSuspended: z.boolean().optional(),
    suspendedReason: z.string().max(500).optional(),
    lock: z.boolean().optional()
  }).strict(),
  params: z.object({
    id: z.string().min(1, 'User ID is required')
  }).optional(),
  query: z.object({}).optional()
});

const adminAssignRoleSchema = z.object({
  body: z.object({
    role: z.enum(['tourist', 'vendor', 'support', 'admin', 'super_admin', 'dpo'], {
      errorMap: () => ({ message: 'Invalid user role specified' })
    })
  }).strict(),
  params: z.object({
    id: z.string().min(1, 'User ID is required')
  }).optional(),
  query: z.object({}).optional()
});

module.exports = {
  registerSchema,
  loginSchema,
  refreshSchema,
  updateProfileSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  twoFactorSchema,
  adminUserStatusSchema,
  adminAssignRoleSchema
};
