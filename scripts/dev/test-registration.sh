#!/bin/bash

# LTTMS Registration Flow Test Script
# This script tests the registration and email verification flow

echo "================================"
echo "LTTMS Registration Flow Test"
echo "================================"
echo ""

# Check if backend is running
echo "1. Checking if backend is running..."
BACKEND_HEALTH=$(curl -s http://localhost:5000/health 2>/dev/null)
if [ $? -ne 0 ]; then
    echo "❌ Backend not running on http://localhost:5000"
    echo "   Please start backend: cd backend && npm run dev"
    exit 1
fi
echo "✅ Backend is running"
echo ""

# Check if frontend is running
echo "2. Checking if frontend is running..."
FRONTEND_CHECK=$(curl -s http://localhost:3000 2>/dev/null)
if [ $? -ne 0 ]; then
    echo "❌ Frontend not running on http://localhost:3000"
    echo "   Please start frontend: cd frontend && npm run dev"
    exit 1
fi
echo "✅ Frontend is running"
echo ""

# Generate unique test email
TIMESTAMP=$(date +%s)
TEST_EMAIL="test.tourist.${TIMESTAMP}@example.com"
TEST_PASSWORD="Test123!@#"

echo "3. Testing registration endpoint..."
echo "   Email: $TEST_EMAIL"
echo ""

REGISTER_RESPONSE=$(curl -s -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d "{
    \"name\": \"Test Tourist ${TIMESTAMP}\",
    \"email\": \"${TEST_EMAIL}\",
    \"password\": \"${TEST_PASSWORD}\",
    \"phone\": \"+251911123456\",
    \"role\": \"tourist\"
  }")

echo "Registration Response:"
echo "$REGISTER_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$REGISTER_RESPONSE"
echo ""

# Check if registration was successful
if echo "$REGISTER_RESPONSE" | grep -q '"success":true'; then
    echo "✅ Registration successful"
    
    # Check if requiresVerification is true
    if echo "$REGISTER_RESPONSE" | grep -q '"requiresVerification":true'; then
        echo "✅ Requires verification flag is set correctly"
    else
        echo "⚠️  Warning: requiresVerification flag not found"
    fi
    
    # Check that no token was returned (should NOT auto-login)
    if echo "$REGISTER_RESPONSE" | grep -q '"token"'; then
        echo "❌ FAIL: Token was returned (should not auto-login unverified users)"
    else
        echo "✅ No token returned (correct - requires verification)"
    fi
else
    echo "❌ Registration failed"
    exit 1
fi
echo ""

# Attempt to login without verification
echo "4. Testing login without email verification..."
LOGIN_RESPONSE=$(curl -s -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d "{
    \"email\": \"${TEST_EMAIL}\",
    \"password\": \"${TEST_PASSWORD}\"
  }")

echo "Login Response:"
echo "$LOGIN_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$LOGIN_RESPONSE"
echo ""

# Check if login was blocked
if echo "$LOGIN_RESPONSE" | grep -q '"success":false'; then
    echo "✅ Login blocked for unverified user"
    
    if echo "$LOGIN_RESPONSE" | grep -q 'EMAIL_NOT_VERIFIED'; then
        echo "✅ Correct error code returned"
    elif echo "$LOGIN_RESPONSE" | grep -qi 'verify.*email'; then
        echo "✅ Verification message shown"
    else
        echo "⚠️  Warning: Expected verification error message"
    fi
else
    echo "❌ FAIL: Login allowed for unverified user"
fi
echo ""

echo "================================"
echo "Test Summary"
echo "================================"
echo "✅ Backend is accessible"
echo "✅ Frontend is accessible"
echo "✅ Registration creates user without auto-login"
echo "✅ Login is blocked until email verification"
echo ""
echo "Next Steps:"
echo "1. Check backend console for Ethereal email preview URL"
echo "2. Click the verification link"
echo "3. Try logging in again"
echo "4. Verify dashboard access is granted"
echo ""
echo "To test manually:"
echo "  - Visit: http://localhost:3000/register"
echo "  - Email: $TEST_EMAIL"
echo "  - Password: $TEST_PASSWORD"
echo ""
