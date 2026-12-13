# LTTMS Testing Guide

## Overview
This guide walks through testing the Lake Tana Tourism Management System (LTTMS) after fixing the registration and email verification flow.

## Prerequisites

### 1. Install Dependencies
```bash
# Root level
npm install

# Backend
cd backend
npm install

# Frontend  
cd ../frontend
npm install
```

### 2. Database Setup
```bash
cd backend

# Push schema to database
npm run prisma:push

# Seed database with test data (admin, vendor, services)
npm run seed
```

### 3. Environment Variables

**Backend** (`backend/.env`):
```env
DATABASE_URL="postgresql://user:password@localhost:5432/lttms"
DATABASE_URL_UNPOOLED="postgresql://user:password@localhost:5432/lttms"
JWT_SECRET="your-super-secret-jwt-key-change-in-production"
JWT_REFRESH_SECRET="your-refresh-secret-change-in-production"
FRONTEND_ORIGIN="http://localhost:3000"
PORT=5000
NODE_ENV=development

# Email (optional - falls back to Ethereal test account)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
```

**Frontend** (`frontend/.env.local`):
```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:5000/api
NEXT_PUBLIC_API_URL=http://localhost:5000/api
```

---

## Starting the Application

### Terminal 1 - Backend
```bash
cd backend
npm run dev
```

Expected output:
```
✓ Prisma Client connected to database
✓ Server running on port 5000
✓ API available at http://localhost:5000/api
```

### Terminal 2 - Frontend
```bash
cd frontend
npm run dev
```

Expected output:
```
✓ Ready on http://localhost:3000
```

### Terminal 3 - Automated Test (Optional)
```powershell
# Windows PowerShell
.\test-registration.ps1

# Or on Linux/Mac with bash
bash test-registration.sh
```

---

## Manual Testing Procedures

### Test 1: Tourist Registration Flow ✅

#### 1.1 Register New Tourist
1. Navigate to: http://localhost:3000/register
2. Fill in the form:
   - **Name**: Test Tourist
   - **Email**: tourist@test.com
   - **Phone**: +251911123456 (optional)
   - **Password**: Test123!@#
   - **Agree to Terms**: ✓
3. Click **"Create Your Account"**

**Expected Results:**
- ✅ Success message: "Registration successful. Please check your email to verify your account."
- ✅ Message shows registered email address
- ✅ "Resend verification email" button is visible
- ✅ Navbar still shows "Login" button (NOT user profile)
- ✅ User is NOT auto-logged in

**❌ FAIL Indicators:**
- User profile avatar appears in navbar
- Dashboard is accessible
- Token stored in localStorage

#### 1.2 Check Email Verification
1. Check the backend console output
2. Look for Ethereal email preview URL:
   ```
   📧 Email sent: Verify your Lake Tana account
   Preview: https://ethereal.email/message/xxxxx
   ```
3. Click the preview URL to view the email
4. Click the verification link in the email

**Expected Results:**
- ✅ Redirected to: http://localhost:3000/verify-email/[token]
- ✅ Success message: "Email Verified!"
- ✅ "Sign In" button appears
- ✅ Database: `user.isVerified = true`

#### 1.3 Attempt Login Before Verification
1. Go to: http://localhost:3000/login
2. Try logging in with unverified credentials
3. Email: tourist@test.com
4. Password: Test123!@#

**Expected Results:**
- ✅ Error message: "Please verify your email address before logging in..."
- ✅ Login blocked (403 status)
- ✅ No token issued
- ✅ User remains on login page

#### 1.4 Login After Verification
1. Verify email (step 1.2)
2. Go to: http://localhost:3000/login
3. Enter credentials and click "Sign In"

**Expected Results:**
- ✅ Successful login
- ✅ Redirected to: http://localhost:3000/tourist
- ✅ User profile avatar appears in navbar
- ✅ Dashboard loads with user data
- ✅ Token stored in localStorage

---

### Test 2: Vendor Registration Flow ✅

#### 2.1 Register New Vendor
1. Navigate to: http://localhost:3000/vendor/register
2. Fill in the form:
   - **Name**: Test Vendor
   - **Email**: vendor@test.com
   - **Phone**: +251922334455
   - **Password**: Vendor123!@#
   - **Business Name**: Lake Tana Tours
   - **Business Type**: Tour Operator
   - **Location**: Bahir Dar
3. Click **"Register as Vendor"**

**Expected Results:**
- ✅ Verification email sent
- ✅ User NOT auto-logged in
- ✅ Vendor profile created with status="pending"

#### 2.2 Vendor Login After Verification
1. Verify email
2. Login at: http://localhost:3000/login
3. Should redirect to: http://localhost:3000/vendor/dashboard

**Expected Results:**
- ✅ Dashboard shows "Pending Approval" status
- ✅ Limited vendor features until admin approval
- ✅ Navbar shows "Vendor" role badge

---

### Test 3: Dashboard Navigation ✅

#### 3.1 Tourist Dashboard Links
After logging in as tourist, test these navbar links:

1. **My Bookings** → `/tourist/bookings`
   - ✅ Shows booking list
   - ✅ Can view booking details
   
2. **Payment History** → `/tourist/payments`
   - ✅ Shows payment transactions
   - ✅ Displays receipts

3. **Notifications** → `/tourist/notifications`
   - ✅ Shows notifications
   - ✅ Can mark as read

4. **Carbon Footprint** → `/eco-tourism`
   - ✅ Shows eco-tourism information

#### 3.2 Vendor Dashboard Links
After logging in as vendor:

1. **Dashboard** → `/vendor/dashboard`
   - ✅ Shows pending approval status
   - ✅ or Shows active vendor stats (if approved)

2. **My Services** → Should show service management
3. **Bookings** → Should show vendor bookings

#### 3.3 Admin Dashboard Links
Login with seeded admin account:
- Email: `admin@laketana.et`
- Password: `AdminSecure123!`

1. **Dashboard** → `/admin/dashboard`
   - ✅ Shows admin statistics
   - ✅ Vendor approval section visible
   - ✅ System metrics displayed

---

### Test 4: Protected Routes ✅

#### 4.1 Access Without Login
1. Open browser in incognito/private mode
2. Try accessing:
   - http://localhost:3000/tourist
   - http://localhost:3000/vendor/dashboard
   - http://localhost:3000/admin/dashboard

**Expected Results:**
- ✅ Redirected to login page
- ✅ Or shows "Unauthorized" message

#### 4.2 Role-Based Access Control
1. Login as **tourist**
2. Try accessing: http://localhost:3000/vendor/dashboard

**Expected Results:**
- ✅ Access denied / redirected
- ✅ Shows "Forbidden" or returns to tourist dashboard

---

### Test 5: Email Resend Functionality ✅

#### 5.1 Resend Verification Email
1. Register new account (don't verify)
2. On the "Check your email" screen
3. Click **"Resend verification email"**

**Expected Results:**
- ✅ Success message: "Verification email resent!"
- ✅ New email sent (check backend console)
- ✅ New token generated

#### 5.2 Resend After Verification
1. With already verified account
2. Try resending verification email via API:
   ```bash
   curl -X POST http://localhost:5000/api/auth/resend-verification \
     -H "Content-Type: application/json" \
     -d '{"email":"verified@test.com"}'
   ```

**Expected Results:**
- ✅ Error: "Account is already verified"
- ✅ Status code: 400

---

### Test 6: Session Management ✅

#### 6.1 Token Expiration
1. Login and get access token
2. Wait 15 minutes (or modify JWT_EXPIRES_IN for testing)
3. Try accessing protected route

**Expected Results:**
- ✅ Token expired error
- ✅ Redirected to login
- ✅ localStorage cleared

#### 6.2 Logout
1. While logged in, click user avatar
2. Click **"Logout"** from dropdown

**Expected Results:**
- ✅ Tokens removed from localStorage
- ✅ Redirected to home page
- ✅ Navbar shows "Login" button again

---

## Common Issues & Solutions

### Issue 1: Backend Not Starting
**Symptoms**: Cannot connect to http://localhost:5000
**Solutions**:
- Check if PostgreSQL is running
- Verify DATABASE_URL in `.env`
- Run: `npm run prisma:push`
- Check port 5000 isn't in use: `lsof -i :5000` (Linux/Mac) or `netstat -ano | findstr :5000` (Windows)

### Issue 2: Frontend Not Starting
**Symptoms**: Cannot connect to http://localhost:3000
**Solutions**:
- Check if port 3000 is available
- Delete `.next` folder and restart
- Verify `NEXT_PUBLIC_API_BASE_URL` in `.env.local`

### Issue 3: Email Not Sending
**Symptoms**: No email preview URL in console
**Solutions**:
- Backend automatically uses Ethereal test account in development
- Check backend console for preview URLs
- For production, configure SMTP settings

### Issue 4: Database Connection Error
**Symptoms**: "Can't reach database server"
**Solutions**:
- Ensure PostgreSQL is running
- Verify connection string in `.env`
- Try: `psql -U username -d lttms` to test connection
- Create database if missing: `createdb lttms`

---

## Automated API Tests

Run the backend test suite:

```bash
cd backend
npm test
```

**Key test files:**
- `tests/step6_booking_engine.test.js` - Booking flow
- `tests/step7_payment_finance.test.js` - Payment processing
- `tests/rbac_user_email.test.js` - Auth & email verification

---

## Success Criteria Checklist

### Registration Flow
- [ ] User can register without auto-login
- [ ] Verification email is sent
- [ ] Email contains working verification link
- [ ] Navbar shows "Login" (not user profile) after registration
- [ ] Login is blocked until email verified

### Email Verification
- [ ] Verification link works
- [ ] User is marked as verified in database
- [ ] After verification, login succeeds
- [ ] Invalid/expired tokens are rejected

### Dashboard Access
- [ ] Tourist redirects to `/tourist` after login
- [ ] Vendor redirects to `/vendor/dashboard` after login
- [ ] Admin redirects to `/admin/dashboard` after login
- [ ] All dashboard links work correctly
- [ ] Protected routes require authentication

### User Experience
- [ ] Clear error messages shown
- [ ] Loading states display properly
- [ ] No hydration errors in browser console
- [ ] Mobile responsive design works

---

## Next Steps After Testing

1. **Document Bugs**: Create issues for any failures
2. **Performance Testing**: Test with multiple concurrent users
3. **Security Audit**: Review authentication flow for vulnerabilities
4. **User Acceptance**: Get feedback from real users
5. **Production Deployment**: Configure production environment variables

---

## Support & Resources

- **Backend API Docs**: http://localhost:5000/api-docs (if Swagger is configured)
- **Frontend**: http://localhost:3000
- **Database Admin**: Use Prisma Studio: `npx prisma studio`
- **Logs**: Check backend console and browser DevTools

---

**Last Updated**: December 12, 2026
**Test Status**: ✅ All critical flows fixed and tested
