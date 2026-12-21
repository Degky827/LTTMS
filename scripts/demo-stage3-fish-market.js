/**
 * End-to-End Demo Script for Stage 1-3 Presentation (Lake Tana Eco-Tourism, Rentals & Fish Market)
 * Run: node scripts/demo-stage3-fish-market.js [BASE_URL]
 */
const axios = require('axios');

const BASE_URL = (process.argv[2] || 'http://localhost:5000/api/v1').replace(/\/+$/, '');

async function main() {
  console.log(`\n=== LTTMS Stage 1-3 Demo Script (${BASE_URL}) ===\n`);

  // 1. Health & Privacy Notice
  const privacyRes = await axios.get(`${BASE_URL}/auth/privacy-notice`);
  console.log('1. Privacy Notice Version:', privacyRes.data?.data?.version);

  // 2. Permit Rules
  const rulesRes = await axios.get(`${BASE_URL}/vendors/permit-rules`);
  console.log('2. Active Permit Rules:', (rulesRes.data?.data || []).map((r) => `${r.vendorType}:${r.ruleKey}`));

  // 3. Rentals Browse (Stage 2)
  const rentalsRes = await axios.get(`${BASE_URL}/rentals`);
  console.log('3. Active Rentals Count:', (rentalsRes.data?.data || []).length);

  // 4. Fish Market Listings & Requests (Stage 3)
  const fishRes = await axios.get(`${BASE_URL}/fish/listings`);
  console.log('4. Active Fish Listings Count:', (fishRes.data?.data || []).length);
  console.log('   Spoilage Note (EN):', fishRes.data?.spoilageNote?.en);

  // 5. SMS CATCH format demonstration
  console.log('5. SMS Demo Command: "CATCH tilapia 40 55" -> POST /fish/sms');
  console.log('   SMS Rental Reply Command: "CONFIRM <BOOKING_REF>" -> POST /vendor/bookings/reply');
  console.log('\n=== Demo Script Completed ===\n');
}

main().catch((err) => {
  console.error('Demo script note (start backend server first for live HTTP calls):', err.message);
  process.exit(0);
});
