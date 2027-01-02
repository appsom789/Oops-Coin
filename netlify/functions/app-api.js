const admin = require("firebase-admin");

const COINS_PER_RUPEE = 20;
const DAILY_WITHDRAWAL_CAP_RUPEES = 350;
const TASKS = ["offerwall", "ads", "bot", "highPayout", "courseOffers", "linkedinRentEarn"];

function getAdmin() {
  if (!admin.apps.length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY;
    if (!projectId || !clientEmail || !privateKey) {
      throw new Error("Firebase environment variables are not configured.");
    }
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n")
      }),
      projectId
    });
  }
  return admin;
}

function reply(statusCode, data) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "POST, OPTIONS"
    },
    body: JSON.stringify(data)
  };
}

function istDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(date);
}

function cleanText(value, name, min, max) {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
    throw new Error(name + " must contain " + min + " to " + max + " characters.");
  }
  return value.trim();
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return reply(200, { success: true });
  if (event.httpMethod !== "POST") return reply(405, { error: "POST required." });

  try {
    const authHeader = event.headers.authorization || event.headers.Authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return reply(401, { error: "Login required." });

    const firebase = getAdmin();
    const decoded = await firebase.auth().verifyIdToken(token);
    const db = firebase.firestore();
    const FV = firebase.firestore.FieldValue;
    const body = JSON.parse(event.body || "{}");
    const action = body.action;
    const data = body.data || {};
    const uid = decoded.uid;

    const authUser = await firebase.auth().getUser(uid);
    if (authUser.disabled) return reply(403, { error: "Account is disabled. Contact support." });

    const controlsRef = db.collection("userControls").doc(uid);
    const controlsSnap = await controlsRef.get();
    const controls = controlsSnap.exists ? controlsSnap.data() : {};
    if (controls.banned === true) return reply(403, { error: "Account temporarily restricted. Contact support." });

    const walletRef = db.collection("wallets").doc(uid);

    if (action === "getAccount") {
      const walletSnap = await walletRef.get();
      const wallet = walletSnap.exists ? walletSnap.data() : { balanceCoins: 0 };
      const taskSnap = await db.collection("system").doc("taskControls").get();
      const taskData = taskSnap.exists ? taskSnap.data() : {};
      const sections = taskData.sections || {};
      const taskState = {};
      for (const key of TASKS) {
        taskState[key] = taskData.globalStop !== true &&
          !(sections[key] && sections[key].enabled === false);
      }
      const historySnap = await db.collection("coinLedger")
        .where("targetUid", "==", uid).limit(50).get();
      const history = historySnap.docs.map(doc => {
        const x = doc.data();
        return {
          id: doc.id, amount: x.amount || 0, direction: x.direction || "",
          reason: x.reason || "", createdAt: x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : null
        };
      }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return reply(200, {
        success: true,
        uid, email: decoded.email || "",
        balanceCoins: Number.isSafeInteger(wallet.balanceCoins) ? wallet.balanceCoins : 0,
        balanceRupees: (Number.isSafeInteger(wallet.balanceCoins) ? wallet.balanceCoins : 0) / COINS_PER_RUPEE,
        coinsPerRupee: COINS_PER_RUPEE,
        dailyWithdrawalCapRupees: DAILY_WITHDRAWAL_CAP_RUPEES,
        withdrawalsPaused: controls.withdrawalsPaused === true,
        tasksPaused: controls.tasksPaused === true,
        taskState, history
      });
    }

    if (action === "recordAppUsage" || action === "getUsageReward") {
      const rewardRef = db.collection("usageRewards").doc(uid);
      const settingsSnap = await db.collection("system").doc("usageRewardControls").get();
      const enabled = !settingsSnap.exists || settingsSnap.data().enabled !== false;
      if (action === "recordAppUsage" && enabled) {
        const today = istDateKey();
        await db.runTransaction(async tx => {
          const snap = await tx.get(rewardRef), old = snap.exists ? snap.data() : {};
          if (old.lastUsageDate === today) return;
          const y = new Date(today + "T00:00:00Z"); y.setUTCDate(y.getUTCDate() - 1);
          const yesterday = y.toISOString().slice(0, 10);
          const streakDays = old.lastUsageDate === yesterday ? (Number(old.streakDays) || 0) + 1 : 1;
          tx.set(rewardRef, { uid, lastUsageDate: today, streakDays,
            streakStartDate: streakDays === 1 ? today : (old.streakStartDate || today),
            updatedAt: FV.serverTimestamp() }, { merge: true });
        });
      }
      const snap = await rewardRef.get(), usage = snap.exists ? snap.data() : {};
      const startDate = usage.streakStartDate || istDateKey();
      const earnings = await db.collection("verifiedTaskEarnings").where("uid", "==", uid).where("status", "==", "VERIFIED").get();
      const earnedRupees = earnings.docs.reduce((sum, doc) => {
        const x = doc.data(), date = x.dateKey || (x.createdAt && x.createdAt.toDate ? istDateKey(x.createdAt.toDate()) : "");
        return date >= startDate && date <= istDateKey() ? sum + (Number(x.amountRupees) || 0) : sum;
      }, 0);
      return reply(200, { success: true, enabled, streakDays: Number(usage.streakDays) || 0,
        lastUsageDate: usage.lastUsageDate || null, earnedRupees, requiredEarnedRupees: 350,
        rewardRupees: 50, rewardCoins: 1000,
        eligible: enabled && Number(usage.streakDays) >= 30 && earnedRupees >= 350,
        claimed: usage.claimed === true });
    }

    if (action === "claimUsageReward") {
      const rewardRef = db.collection("usageRewards").doc(uid);
      const settings = await db.collection("system").doc("usageRewardControls").get();
      if (settings.exists && settings.data().enabled === false) throw new Error("30-Day Reward is paused.");
      const snap = await rewardRef.get();
      if (!snap.exists) throw new Error("30 consecutive days are not complete.");
      const usage = snap.data(), startDate = usage.streakStartDate || istDateKey(), today = istDateKey();
      const earnings = await db.collection("verifiedTaskEarnings").where("uid", "==", uid).where("status", "==", "VERIFIED").get();
      const earnedRupees = earnings.docs.reduce((sum, doc) => {
        const x = doc.data(), date = x.dateKey || (x.createdAt && x.createdAt.toDate ? istDateKey(x.createdAt.toDate()) : "");
        return date >= startDate && date <= today ? sum + (Number(x.amountRupees) || 0) : sum;
      }, 0);
      if (Number(usage.streakDays) < 30 || usage.lastUsageDate !== today || earnedRupees < 350) throw new Error("Open the app today and complete 30 consecutive days plus ₹350 verified task earnings.");
      const walletRef = db.collection("wallets").doc(uid), ledgerRef = db.collection("coinLedger").doc("usage_reward_" + uid);
      await db.runTransaction(async tx => {
        const [latest, wallet, ledger] = await Promise.all([tx.get(rewardRef), tx.get(walletRef), tx.get(ledgerRef)]);
        if (!latest.exists || latest.data().claimed === true || ledger.exists) throw new Error("Reward already claimed.");
        if (Number(latest.data().streakDays) < 30) throw new Error("30-day streak is not valid.");
        const before = wallet.exists ? Number(wallet.data().balanceCoins) || 0 : 0;
        tx.set(walletRef, { balanceCoins: before + 1000, updatedAt: FV.serverTimestamp() }, { merge: true });
        tx.update(rewardRef, { claimed: true, claimedAt: FV.serverTimestamp() });
        tx.create(ledgerRef, { targetUid: uid, amount: 1000, direction: "ADD", balanceBefore: before,
          balanceAfter: before + 1000, reason: "30-Day Continuous App Usage Reward (₹50)", createdAt: FV.serverTimestamp() });
      });
      return reply(200, { success: true, rewardRupees: 50, rewardCoins: 1000 });
    }

    if (action === "submitDeposit") {
      const amountRupees = data.amountRupees;
      const utr = cleanText(data.utr, "UTR", 6, 80);
      if (!Number.isSafeInteger(amountRupees) || amountRupees < 50 || amountRupees > 100000) {
        throw new Error("Deposit amount must be ₹50 to ₹1,00,000.");
      }
      const duplicate = await db.collection("depositRequests").where("utr", "==", utr).limit(1).get();
      if (!duplicate.empty) throw new Error("This UTR has already been submitted.");
      const ref = db.collection("depositRequests").doc();
      await ref.set({
        uid, amountRupees, utr, status: "PENDING",
        createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp()
      });
      return reply(200, { success: true, requestId: ref.id, status: "PENDING" });
    }

    if (action === "requestWithdrawal") {
      if (controls.withdrawalsPaused === true) {
        return reply(403, { error: "Withdrawals are temporarily paused for your account." });
      }
      const amountRupees = data.amountRupees;
      const upiId = cleanText(data.upiId, "UPI ID", 5, 120);
      if (!Number.isSafeInteger(amountRupees) || amountRupees < 1 || amountRupees > DAILY_WITHDRAWAL_CAP_RUPEES) {
        throw new Error("Withdrawal must be between ₹1 and ₹350.");
      }
      const amountCoins = amountRupees * COINS_PER_RUPEE;
      const dateKey = istDateKey();
      const wallet = walletRef;
      const reqRef = db.collection("withdrawals").doc();
      const dayRef = db.collection("withdrawalDaily").doc(uid + "_" + dateKey);
      const ledgerRef = db.collection("coinLedger").doc("withdraw_" + reqRef.id);

      await db.runTransaction(async tx => {
        const [walletSnap, daySnap] = await Promise.all([tx.get(wallet), tx.get(dayRef)]);
        const current = walletSnap.exists ? walletSnap.data().balanceCoins || 0 : 0;
        const used = daySnap.exists ? daySnap.data().requestedRupees || 0 : 0;
        if (!Number.isSafeInteger(current) || current < amountCoins) throw new Error("Insufficient coin balance.");
        if (used + amountRupees > DAILY_WITHDRAWAL_CAP_RUPEES) {
          throw new Error("Daily limit exceeded. Remaining limit: ₹" + Math.max(0, DAILY_WITHDRAWAL_CAP_RUPEES - used) + ".");
        }
        tx.set(wallet, { balanceCoins: current - amountCoins, updatedAt: FV.serverTimestamp() }, { merge: true });
        tx.set(dayRef, { uid, dateKey, requestedRupees: used + amountRupees, updatedAt: FV.serverTimestamp() }, { merge: true });
        tx.create(reqRef, {
          uid, amountRupees, amountCoins, upiId, status: "PENDING",
          dateKey, createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp()
        });
        tx.create(ledgerRef, {
          targetUid: uid, amount: amountCoins, direction: "DEDUCT",
          balanceBefore: current, balanceAfter: current - amountCoins,
          reason: "Withdrawal request " + reqRef.id, createdAt: FV.serverTimestamp()
        });
      });
      return reply(200, {
        success: true, requestId: reqRef.id, status: "PENDING",
        amountRupees, amountCoins, balanceCoins: (await wallet.get()).data().balanceCoins
      });
    }

    if (action === "listMyRequests") {
      const [deposits, withdrawals] = await Promise.all([
        db.collection("depositRequests").where("uid", "==", uid).limit(50).get(),
        db.collection("withdrawals").where("uid", "==", uid).limit(50).get()
      ]);
      const map = (snap, type) => snap.docs.map(doc => {
        const x = doc.data();
        return {
          id: doc.id, type, amountRupees: x.amountRupees || 0,
          status: x.status || "PENDING",
          createdAt: x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : null
        };
      });
      const requests = [...map(deposits, "DEPOSIT"), ...map(withdrawals, "WITHDRAWAL")]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return reply(200, { success: true, requests });
    }

    return reply(400, { error: "Unknown action." });
  } catch (error) {
    console.error("App API error:", error);
    return reply(400, { error: error.message || "Server error." });
  }
};
