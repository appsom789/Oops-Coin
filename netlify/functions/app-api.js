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
