const admin = require("firebase-admin");
const usageRules = require("./usage-reward-rules");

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
          const next = usageRules.nextStreak(old, today);
          if (next.alreadyRecorded) return;
          tx.set(rewardRef, { uid, lastUsageDate: today, streakDays: next.streakDays,
            streakStartDate: next.streakStartDate, updatedAt: FV.serverTimestamp() }, { merge: true });
        });
      }
      const snap = await rewardRef.get(), usage = snap.exists ? snap.data() : {};
      const startDate = usage.streakStartDate || istDateKey();
      const earnings = await db.collection("verifiedTaskEarnings").where("uid", "==", uid).where("status", "==", "VERIFIED").get();
      const earnedRupees = usageRules.totalVerifiedEarnings(
        earnings.docs.map(doc => doc.data()).map(x => ({
          ...x, dateKey: x.dateKey || (x.createdAt && x.createdAt.toDate ? istDateKey(x.createdAt.toDate()) : "")
        })), startDate, istDateKey()
      );
      return reply(200, { success: true, enabled, streakDays: Number(usage.streakDays) || 0,
        lastUsageDate: usage.lastUsageDate || null, earnedRupees, requiredEarnedRupees: 350,
        rewardRupees: 50, rewardCoins: 1000,
        eligible: usageRules.isEligible({ enabled, streakDays: usage.streakDays, earnedRupees }),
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
      const earnedRupees = usageRules.totalVerifiedEarnings(
        earnings.docs.map(doc => doc.data()).map(x => ({
          ...x, dateKey: x.dateKey || (x.createdAt && x.createdAt.toDate ? istDateKey(x.createdAt.toDate()) : "")
        })), startDate, today
      );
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


    if (action === "getProfile" || action === "updateProfile") {
      const profileRef = db.collection("userProfiles").doc(uid);
      if (action === "updateProfile") {
        const name = cleanText(data.name, "Name", 2, 60);
        const gender = ["Male", "Female", "Other", "Prefer not to say"].includes(data.gender) ? data.gender : "Prefer not to say";
        const phone = typeof data.phone === "string" ? data.phone.trim().replace(/[^0-9+]/g, "").slice(0, 16) : "";
        await profileRef.set({ uid, name, gender, phone, email: decoded.email || "", updatedAt: FV.serverTimestamp() }, { merge: true });
      }
      const snap = await profileRef.get();
      const p = snap.exists ? snap.data() : {};
      return reply(200, { success: true, profile: { name: p.name || authUser.displayName || "", gender: p.gender || "Prefer not to say", phone: p.phone || "", email: decoded.email || "", uid } });
    }

    if (action === "submitFeedback") {
      const message = cleanText(data.message, "Feedback", 5, 2000);
      const category = ["App issue", "Payment", "Task", "Suggestion", "Other"].includes(data.category) ? data.category : "Other";
      const ref = db.collection("feedback").doc();
      await ref.set({ uid, message, category, status: "OPEN", createdAt: FV.serverTimestamp() });
      return reply(200, { success: true, feedbackId: ref.id, status: "OPEN" });
    }

    if (action === "getReferralData") {
      const crypto = require("crypto");
      const code = "OOPS" + crypto.createHash("sha256").update(uid).digest("hex").slice(0, 8).toUpperCase();
      const snap = await db.collection("referrals").where("referrerUid", "==", uid).limit(100).get();
      const referrals = snap.docs.map(d => { const x=d.data(); return { id:d.id, status:x.status || "PENDING", createdAt:x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : null, rewardCoins:Number(x.rewardCoins)||0 }; });
      return reply(200, { success:true, code, referrals, total:referrals.length, rewardCoins:referrals.reduce((n,x)=>n+x.rewardCoins,0), attributionEnabled:false });
    }

    if (action === "listTasks" || action === "listMyTasks") {
      const mine = action === "listMyTasks";
      const snap = mine
        ? await db.collection("taskSubmissions").where("uid", "==", uid).limit(100).get()
        : await db.collection("taskCatalog").where("active", "==", true).limit(100).get();
      const items = snap.docs.map(d => { const x=d.data(); return { id:d.id, title:x.title || x.taskName || "Task", description:x.description || "", category:x.category || "General", rewardRupees:Number(x.rewardRupees)||0, status:x.status || (x.active ? "AVAILABLE" : "PENDING"), createdAt:x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : null }; });
      return reply(200, { success:true, items });
    }

    if (action === "submitTask") {
      const taskId = cleanText(data.taskId, "Task ID", 1, 128);
      const proof = cleanText(data.proof, "Task proof", 5, 1000);
      const taskRef = db.collection("taskCatalog").doc(taskId);
      const taskSnap = await taskRef.get();
      if (!taskSnap.exists || taskSnap.data().active !== true) throw new Error("This task is not available.");
      const task = taskSnap.data();
      const duplicate = await db.collection("taskSubmissions").where("uid", "==", uid).where("taskId", "==", taskId).where("status", "in", ["PENDING", "VERIFIED"]).limit(1).get();
      if (!duplicate.empty) throw new Error("You have already submitted this task.");
      const ref = db.collection("taskSubmissions").doc();
      await ref.set({ uid, taskId, taskName: task.title || "Task", proof, rewardRupees: Number(task.rewardRupees)||0, status:"PENDING", createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() });
      return reply(200, { success:true, submissionId:ref.id, status:"PENDING" });
    }

    if (action === "getLeaderboard") {
      const period = ["Weekly", "Monthly", "All time"].includes(data.period) ? data.period : "Weekly";
      const now = new Date();
      const cutoff = new Date(now);
      if (period === "Weekly") cutoff.setDate(cutoff.getDate() - 7);
      if (period === "Monthly") cutoff.setDate(cutoff.getDate() - 30);
      const snap = await db.collection("verifiedTaskEarnings").where("status", "==", "VERIFIED").limit(5000).get();
      const totals = new Map();
      for (const d of snap.docs) {
        const x=d.data(), dt=x.createdAt && x.createdAt.toDate ? x.createdAt.toDate() : null;
        if (!x.uid || (period !== "All time" && (!dt || dt < cutoff))) continue;
        totals.set(x.uid, (totals.get(x.uid)||0) + (Number(x.amountRupees)||0));
      }
      const ranked = await Promise.all([...totals.entries()].sort((a,b)=>b[1]-a[1]).slice(0,50).map(async ([userUid, earnedRupees]) => {
        const p = await db.collection("userProfiles").doc(userUid).get();
        const name = p.exists && p.data().name ? p.data().name : "OOPS COIN User";
        return { name, earnedRupees };
      }));
      return reply(200, { success:true, period, rankings:ranked });
    }

    if (action === "getNotifications" || action === "markNotificationRead") {
      if (action === "markNotificationRead") {
        const id = cleanText(data.id, "Notification ID", 1, 128);
        const ref = db.collection("userNotifications").doc(id);
        const snap = await ref.get();
        if (!snap.exists || (snap.data().uid && snap.data().uid !== uid)) throw new Error("Notification not found.");
        await ref.set({ readBy: firebase.firestore.FieldValue.arrayUnion(uid) }, { merge:true });
        return reply(200, { success:true });
      }
      const [personal, global] = await Promise.all([
        db.collection("userNotifications").where("uid", "==", uid).limit(50).get(),
        db.collection("userNotifications").where("audience", "==", "ALL").limit(50).get()
      ]);
      const seen = new Set();
      const items = [...personal.docs, ...global.docs].filter(d=>!seen.has(d.id) && seen.add(d.id)).map(d=>{const x=d.data();return {id:d.id,title:x.title||"Notification",message:x.message||"",createdAt:x.createdAt&&x.createdAt.toMillis?x.createdAt.toMillis():null,read:Array.isArray(x.readBy)&&x.readBy.includes(uid)};}).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
      return reply(200, { success:true, notifications:items });
    }

    if (action === "createAgentOrder" || action === "listAgentOrders") {
      if (action === "listAgentOrders") {
        const snap = await db.collection("agentOrders").where("uid", "==", uid).limit(50).get();
        return reply(200, { success:true, orders:snap.docs.map(d=>{const x=d.data();return {id:d.id,agents:x.agents,priceRupees:x.priceRupees,status:x.status||"PENDING",createdAt:x.createdAt&&x.createdAt.toMillis?x.createdAt.toMillis():null};}) });
      }
      const packages = { "30":100, "50":150, "70":199 };
      const agents = String(data.agents || "");
      if (!Object.prototype.hasOwnProperty.call(packages, agents)) throw new Error("Invalid agent package.");
      const ref = db.collection("agentOrders").doc();
      await ref.set({ uid, agents:Number(agents), priceRupees:packages[agents], status:"PENDING_PAYMENT", createdAt:FV.serverTimestamp(), updatedAt:FV.serverTimestamp() });
      return reply(200, { success:true, orderId:ref.id, agents:Number(agents), priceRupees:packages[agents], status:"PENDING_PAYMENT", message:"Order request created. Payment and admin confirmation are still required." });
    }

    return reply(400, { error: "Unknown action." });
  } catch (error) {
    console.error("App API error:", error);
    return reply(400, { error: error.message || "Server error." });
  }
};
