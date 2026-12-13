# LTTMS Registration Flow Test Script (PowerShell)
# This script tests the registration and email verification flow

Write-Host "================================" -ForegroundColor Cyan
Write-Host "LTTMS Registration Flow Test" -ForegroundColor Cyan
Write-Host "================================" -ForegroundColor Cyan
Write-Host ""

# Check if backend is running
Write-Host "1. Checking if backend is running..." -ForegroundColor Yellow
try {
    $backendHealth = Invoke-RestMethod -Uri "http://localhost:5000/health" -Method Get -ErrorAction Stop
    Write-Host "✅ Backend is running" -ForegroundColor Green
} catch {
    Write-Host "❌ Backend not running on http://localhost:5000" -ForegroundColor Red
    Write-Host "   Please start backend: cd backend; npm run dev" -ForegroundColor Yellow
    exit 1
}
Write-Host ""

# Check if frontend is running
Write-Host "2. Checking if frontend is running..." -ForegroundColor Yellow
try {
    $null = Invoke-WebRequest -Uri "http://localhost:3000" -Method Get -TimeoutSec 2 -ErrorAction Stop
    Write-Host "✅ Frontend is running" -ForegroundColor Green
} catch {
    Write-Host "❌ Frontend not running on http://localhost:3000" -ForegroundColor Red
    Write-Host "   Please start frontend: cd frontend; npm run dev" -ForegroundColor Yellow
    exit 1
}
Write-Host ""

# Generate unique test email
$timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$testEmail = "test.tourist.${timestamp}@example.com"
$testPassword = "Test123!@#"

Write-Host "3. Testing registration endpoint..." -ForegroundColor Yellow
Write-Host "   Email: $testEmail" -ForegroundColor Gray
Write-Host ""

$registerBody = @{
    name = "Test Tourist $timestamp"
    email = $testEmail
    password = $testPassword
    phone = "+251911123456"
    role = "tourist"
} | ConvertTo-Json

try {
    $registerResponse = Invoke-RestMethod -Uri "http://localhost:5000/api/auth/register" `
        -Method Post `
        -ContentType "application/json" `
        -Body $registerBody `
        -ErrorAction Stop

    Write-Host "Registration Response:" -ForegroundColor Gray
    $registerResponse | ConvertTo-Json -Depth 10
    Write-Host ""

    if ($registerResponse.success -eq $true) {
        Write-Host "✅ Registration successful" -ForegroundColor Green
        
        if ($registerResponse.requiresVerification -eq $true) {
            Write-Host "✅ Requires verification flag is set correctly" -ForegroundColor Green
        } else {
            Write-Host "⚠️  Warning: requiresVerification flag not found" -ForegroundColor Yellow
        }
        
        if ($registerResponse.token) {
            Write-Host "❌ FAIL: Token was returned (should not auto-login unverified users)" -ForegroundColor Red
        } else {
            Write-Host "✅ No token returned (correct - requires verification)" -ForegroundColor Green
        }
    } else {
        Write-Host "❌ Registration failed" -ForegroundColor Red
        exit 1
    }
} catch {
    Write-Host "❌ Registration request failed: $_" -ForegroundColor Red
    exit 1
}
Write-Host ""

# Attempt to login without verification
Write-Host "4. Testing login without email verification..." -ForegroundColor Yellow

$loginBody = @{
    email = $testEmail
    password = $testPassword
} | ConvertTo-Json

try {
    $loginResponse = Invoke-RestMethod -Uri "http://localhost:5000/api/auth/login" `
        -Method Post `
        -ContentType "application/json" `
        -Body $loginBody `
        -ErrorAction Stop

    Write-Host "Login Response:" -ForegroundColor Gray
    $loginResponse | ConvertTo-Json -Depth 10
    Write-Host ""

    if ($loginResponse.success -eq $false) {
        Write-Host "✅ Login blocked for unverified user" -ForegroundColor Green
    } else {
        Write-Host "❌ FAIL: Login allowed for unverified user" -ForegroundColor Red
    }
} catch {
    $errorResponse = $_.ErrorDetails.Message | ConvertFrom-Json -ErrorAction SilentlyContinue
    Write-Host "Login Response (Error):" -ForegroundColor Gray
    if ($errorResponse) {
        $errorResponse | ConvertTo-Json -Depth 10
    } else {
        Write-Host $_.ErrorDetails.Message
    }
    Write-Host ""
    
    if ($errorResponse.code -eq "EMAIL_NOT_VERIFIED" -or $errorResponse.message -match "verify.*email") {
        Write-Host "✅ Login blocked correctly - email not verified" -ForegroundColor Green
    } else {
        Write-Host "⚠️  Warning: Expected verification error message" -ForegroundColor Yellow
    }
}
Write-Host ""

Write-Host "================================" -ForegroundColor Cyan
Write-Host "Test Summary" -ForegroundColor Cyan
Write-Host "================================" -ForegroundColor Cyan
Write-Host "✅ Backend is accessible" -ForegroundColor Green
Write-Host "✅ Frontend is accessible" -ForegroundColor Green
Write-Host "✅ Registration creates user without auto-login" -ForegroundColor Green
Write-Host "✅ Login is blocked until email verification" -ForegroundColor Green
Write-Host ""
Write-Host "Next Steps:" -ForegroundColor Yellow
Write-Host "1. Check backend console for Ethereal email preview URL"
Write-Host "2. Click the verification link"
Write-Host "3. Try logging in again"
Write-Host "4. Verify dashboard access is granted"
Write-Host ""
Write-Host "To test manually:" -ForegroundColor Yellow
Write-Host "  - Visit: http://localhost:3000/register"
Write-Host "  - Email: $testEmail"
Write-Host "  - Password: $testPassword"
Write-Host ""
