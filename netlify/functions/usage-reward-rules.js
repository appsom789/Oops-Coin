"use strict";

function nextStreak(previous, today) {
  if (previous && previous.lastUsageDate === today) {
    return { streakDays: Number(previous.streakDays) || 1, streakStartDate: previous.streakStartDate || today, alreadyRecorded: true };
  }
  const d = new Date(today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  const yesterday = d.toISOString().slice(0, 10);
  const continues = previous && previous.lastUsageDate === yesterday;
  return {
    streakDays: continues ? (Number(previous.streakDays) || 0) + 1 : 1,
    streakStartDate: continues ? (previous.streakStartDate || today) : today,
    alreadyRecorded: false
  };
}

function totalVerifiedEarnings(records, startDate, endDate) {
  return records.reduce((sum, record) => {
    const date = record.dateKey || "";
    const amount = Number(record.amountRupees);
    if (record.status !== "VERIFIED" || date < startDate || date > endDate) return sum;
    if (!Number.isSafeInteger(amount) || amount < 0) return sum;
    return sum + amount;
  }, 0);
}

function isEligible({ enabled, streakDays, earnedRupees, requiredDays = 30, requiredEarnings = 350 }) {
  return enabled === true && Number(streakDays) >= requiredDays && Number(earnedRupees) >= requiredEarnings;
}

module.exports = { nextStreak, totalVerifiedEarnings, isEligible };
