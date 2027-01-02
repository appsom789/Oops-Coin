"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { nextStreak, totalVerifiedEarnings, isEligible } = require("./usage-reward-rules");

test("same-day app opens do not increment streak", () => {
  assert.deepEqual(nextStreak({ lastUsageDate: "2027-01-02", streakDays: 4, streakStartDate: "2026-12-30" }, "2027-01-02"),
    { streakDays: 4, streakStartDate: "2026-12-30", alreadyRecorded: true });
});
test("consecutive day increments streak", () => {
  assert.deepEqual(nextStreak({ lastUsageDate: "2027-01-01", streakDays: 4, streakStartDate: "2026-12-29" }, "2027-01-02"),
    { streakDays: 5, streakStartDate: "2026-12-29", alreadyRecorded: false });
});
test("missed day resets streak", () => {
  assert.deepEqual(nextStreak({ lastUsageDate: "2026-12-31", streakDays: 9, streakStartDate: "2026-12-23" }, "2027-01-02"),
    { streakDays: 1, streakStartDate: "2027-01-02", alreadyRecorded: false });
});
test("only verified earnings inside the streak count", () => {
  const rows = [
    { status: "VERIFIED", dateKey: "2027-01-01", amountRupees: 200 },
    { status: "PENDING", dateKey: "2027-01-01", amountRupees: 500 },
    { status: "VERIFIED", dateKey: "2026-12-31", amountRupees: 300 },
    { status: "VERIFIED", dateKey: "2027-01-02", amountRupees: 150 }
  ];
  assert.equal(totalVerifiedEarnings(rows, "2027-01-01", "2027-01-02"), 350);
});
test("reward eligibility requires both 30 days and ₹350", () => {
  assert.equal(isEligible({ enabled: true, streakDays: 30, earnedRupees: 350 }), true);
  assert.equal(isEligible({ enabled: true, streakDays: 29, earnedRupees: 500 }), false);
  assert.equal(isEligible({ enabled: true, streakDays: 30, earnedRupees: 349 }), false);
  assert.equal(isEligible({ enabled: false, streakDays: 30, earnedRupees: 500 }), false);
});
