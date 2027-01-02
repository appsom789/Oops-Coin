const admin = require("firebase-admin");

const TASKS = [
  "offerwall",
  "ads",
  "bot",
  "highPayout",
  "courseOffers",
  "linkedinRentEarn"
];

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
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, "\n")
      }),
      projectId
    });
  }
  return admin;
}

function response(statusCode, data) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "https://oops-coin-admin.netlify.app",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "POST, OPTIONS"
    },
    body: JSON.stringify(data)
  };
}

function validateReason(reason) {
  if (typeof reason !== "string" ||
      reason.trim().length < 5 ||
      reason.trim().length > 500) {
    throw new Error("Reason must contain 5 to 500 characters.");
  }
  return reason.trim();
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return response(200, { success: true });
  }

  if (event.httpMethod !== "POST") {
    return response(405, { error: "POST required." });
  }

  try {
    const authHeader = event.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : "";

    if (!token) {
      return response(401, { error: "Login required." });
    }

    const firebase = getAdmin();
    const decoded = await firebase.auth().verifyIdToken(token);
    const db = firebase.firestore();
    const FieldValue = firebase.firestore.FieldValue;

    const adminSnap = await db.collection("admins")
      .doc(decoded.uid).get();

    if (!adminSnap.exists ||
        adminSnap.data().active !== true ||
        adminSnap.data().role !== "admin") {
      return response(403, { error: "Administrator access required." });
    }

    const body = JSON.parse(event.body || "{}");
    const action = body.action;
    const data = body.data || {};

    if (action === "adminListUsers") {
      const page = await firebase.auth().listUsers(1000);
      const users = page.users.map((u) => ({
        uid: u.uid,
        email: u.email || "",
        displayName: u.displayName || "",
        createdAt: u.metadata.creationTime || "",
        lastSignInAt: u.metadata.lastSignInTime || "",
        disabled: u.disabled === true,
        emailVerified: u.emailVerified === true
      }));
      return response(200, { success: true, users, pageToken: page.pageToken || null });
    }

    if (action === "adminHealth") {
      return response(200, {
        success: true,
        message: "OOPS COIN backend is responding.",
        adminUid: decoded.uid
      });
    }

    if (action === "adminGetTaskState") {
      const snap = await db.collection("system")
        .doc("taskControls").get();
      const saved = snap.exists ? snap.data() : {};

      return response(200, {
        success: true,
        globalStop: saved.globalStop === true,
        sections: saved.sections || {},
        adminUid: decoded.uid
      });
    }

    if (action === "adminSetTaskState") {
      const { taskKey, enabled } = data;
      const reason = validateReason(data.reason);

      if (typeof enabled !== "boolean") {
        throw new Error("enabled must be true or false.");
      }

      if (taskKey !== "ALL" && !TASKS.includes(taskKey)) {
        throw new Error("Unknown task section.");
      }

      const ref = db.collection("system").doc("taskControls");
      const auditRef = db.collection("adminAuditLogs").doc();

      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const old = snap.exists ? snap.data() : {};
        const sections = old.sections || {};

        if (taskKey === "ALL") {
          const next = {};
          for (const key of TASKS) {
            next[key] = {
              enabled,
              updatedBy: decoded.uid,
              reason,
              updatedAt: FieldValue.serverTimestamp()
            };
          }

          tx.set(ref, {
            globalStop: !enabled,
            sections: next,
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });
        } else {
          tx.set(ref, {
            globalStop: enabled ? false : old.globalStop === true,
            sections: {
              ...sections,
              [taskKey]: {
                enabled,
                updatedBy: decoded.uid,
                reason,
                updatedAt: FieldValue.serverTimestamp()
              }
            },
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });
        }

        tx.create(auditRef, {
          action: enabled ? "TASK_START" : "TASK_STOP",
          target: taskKey,
          reason,
          adminUid: decoded.uid,
          createdAt: FieldValue.serverTimestamp()
        });
      });

      return response(200, { success: true, taskKey, enabled });
    }

    if (action === "adminRecordVerifiedTaskEarning") {
      const uid = typeof data.uid === "string" ? data.uid.trim() : "";
      const amountRupees = data.amountRupees;
      const taskName = typeof data.taskName === "string" ? data.taskName.trim() : "";
      const taskReference = typeof data.taskReference === "string" ? data.taskReference.trim() : "";
      const idempotencyKey = typeof data.idempotencyKey === "string" ? data.idempotencyKey.trim() : "";
      const reason = validateReason(data.reason);
      if (!uid || uid.length > 128) throw new Error("Valid user UID is required.");
      if (!Number.isSafeInteger(amountRupees) || amountRupees < 1 || amountRupees > 100000) throw new Error("Verified task earning must be ₹1 to ₹1,00,000.");
      if (taskName.length < 2 || taskName.length > 80) throw new Error("Task name must contain 2 to 80 characters.");
      if (taskReference.length < 3 || taskReference.length > 120) throw new Error("Task reference must contain 3 to 120 characters.");
      if (!/^[A-Za-z0-9_-]{12,100}$/.test(idempotencyKey)) throw new Error("A valid unique idempotency key is required.");
      await firebase.auth().getUser(uid);
      const earningRef = db.collection("verifiedTaskEarnings").doc("admin_" + idempotencyKey);
      const auditRef = db.collection("adminAuditLogs").doc();
      const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      await db.runTransaction(async tx => {
        const existing = await tx.get(earningRef);
        if (existing.exists) throw new Error("This task earning has already been recorded.");
        tx.create(earningRef, {
          uid, amountRupees, taskName, taskReference, dateKey, status: "VERIFIED",
          verifiedBy: decoded.uid, reason, idempotencyKey,
          createdAt: FieldValue.serverTimestamp()
        });
        tx.create(auditRef, {
          action: "TASK_EARNING_VERIFIED", target: uid, amountRupees, taskName,
          taskReference, reason, adminUid: decoded.uid, createdAt: FieldValue.serverTimestamp()
        });
      });
      return response(200, { success: true, uid, amountRupees, status: "VERIFIED" });
    }

    if (action === "adminGetUsageRewardState") {
      const snap = await db.collection("system").doc("usageRewardControls").get();
      return response(200, { success: true, enabled: !snap.exists || snap.data().enabled !== false });
    }
    if (action === "adminSetUsageRewardState") {
      const enabled = data.enabled, reason = validateReason(data.reason);
      if (typeof enabled !== "boolean") throw new Error("enabled must be true or false.");
      const ref = db.collection("system").doc("usageRewardControls"), auditRef = db.collection("adminAuditLogs").doc();
      await db.runTransaction(async tx => {
        tx.set(ref, { enabled, reason, updatedBy: decoded.uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        tx.create(auditRef, { action: enabled ? "USAGE_REWARD_START" : "USAGE_REWARD_STOP",
          target: "30_DAY_USAGE_REWARD", reason, adminUid: decoded.uid, createdAt: FieldValue.serverTimestamp() });
      });
      return response(200, { success: true, enabled });
    }

    if (action === "adminListAuditLogs") {
      const limit = Math.min(100, Math.max(1, Number(data.limit) || 50));
      const snap = await db.collection("adminAuditLogs")
        .orderBy("createdAt", "desc")
        .limit(limit)
        .get();
      const logs = snap.docs.map((doc) => {
        const item = doc.data();
        return {
          id: doc.id,
          action: item.action || "UNKNOWN",
          target: item.target || "",
          targetUid: item.targetUid || "",
          amount: Number.isSafeInteger(item.amount) ? item.amount : null,
          balanceBefore: Number.isSafeInteger(item.balanceBefore) ? item.balanceBefore : null,
          balanceAfter: Number.isSafeInteger(item.balanceAfter) ? item.balanceAfter : null,
          reason: item.reason || "",
          adminUid: item.adminUid || "",
          createdAt: item.createdAt && typeof item.createdAt.toMillis === "function" ? item.createdAt.toMillis() : null
        };
      });
      return response(200, { success: true, logs });
    }

    if (action === "adminAdjustCoins") {
      const {
        targetUid, amount, direction, idempotencyKey
      } = data;

      const reason = validateReason(data.reason);

      if (typeof targetUid !== "string" ||
          !targetUid || targetUid.length > 128) {
        throw new Error("Valid target user UID required.");
      }

      if (!Number.isSafeInteger(amount) ||
          amount <= 0 || amount > 1000000) {
        throw new Error("Invalid coin amount.");
      }

      if (!["ADD", "DEDUCT"].includes(direction)) {
        throw new Error("Direction must be ADD or DEDUCT.");
      }

      if (typeof idempotencyKey !== "string" ||
          !/^[a-zA-Z0-9_-]{12,100}$/.test(idempotencyKey)) {
        throw new Error("Unique idempotency key required.");
      }

      const walletRef = db.collection("wallets").doc(targetUid);
      const operationRef = db.collection("coinOperations").doc(idempotencyKey);
      const ledgerRef = db.collection("coinLedger").doc(idempotencyKey);
      const auditRef = db.collection("adminAuditLogs").doc();

      let updatedBalance = 0;

      await db.runTransaction(async (tx) => {
        const operation = await tx.get(operationRef);
        if (operation.exists) {
          throw new Error("This coin operation was already processed.");
        }

        const wallet = await tx.get(walletRef);
        const current = wallet.exists
          ? wallet.data().balanceCoins || 0
          : 0;

        const next = direction === "ADD"
          ? current + amount
          : current - amount;

        if (!Number.isSafeInteger(current) ||
            current < 0 ||
            !Number.isSafeInteger(next) ||
            next < 0) {
          throw new Error("Insufficient or invalid coin balance.");
        }

        updatedBalance = next;

        tx.set(walletRef, {
          balanceCoins: next,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        tx.create(operationRef, {
          targetUid, amount, direction,
          adminUid: decoded.uid,
          createdAt: FieldValue.serverTimestamp()
        });

        tx.create(ledgerRef, {
          targetUid, amount, direction,
          balanceBefore: current,
          balanceAfter: next,
          reason,
          adminUid: decoded.uid,
          createdAt: FieldValue.serverTimestamp()
        });

        tx.create(auditRef, {
          action: "COIN_" + direction,
          targetUid, amount,
          balanceBefore: current,
          balanceAfter: next,
          reason,
          adminUid: decoded.uid,
          createdAt: FieldValue.serverTimestamp()
        });
      });

      return response(200, {
        success: true,
        balanceCoins: updatedBalance
      });
    }


    if (action === "adminCreateTask") {
      const title = typeof data.title === "string" ? data.title.trim() : "";
      const description = typeof data.description === "string" ? data.description.trim() : "";
      const rewardRupees = Number(data.rewardRupees);
      const category = typeof data.category === "string" ? data.category.trim().slice(0,40) : "General";
      if (title.length < 3 || title.length > 100) throw new Error("Task title must be 3 to 100 characters.");
      if (description.length > 1000) throw new Error("Description is too long.");
      if (!Number.isSafeInteger(rewardRupees) || rewardRupees < 0 || rewardRupees > 100000) throw new Error("Invalid task reward.");
      const ref = db.collection("taskCatalog").doc();
      await ref.set({ title, description, rewardRupees, category, active: data.active !== false, createdBy: decoded.uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      await db.collection("adminAuditLogs").add({ action:"TASK_CREATED", target:ref.id, reason:validateReason(data.reason), adminUid:decoded.uid, createdAt:FieldValue.serverTimestamp() });
      return response(200, { success:true, taskId:ref.id });
    }

    if (action === "adminListTaskSubmissions") {
      const snap = await db.collection("taskSubmissions").limit(300).get();
      const items = snap.docs.map(d=>{const x=d.data();return {id:d.id,uid:x.uid||"",taskId:x.taskId||"",taskName:x.taskName||"",proof:x.proof||"",rewardRupees:Number(x.rewardRupees)||0,status:x.status||"PENDING",createdAt:x.createdAt&&x.createdAt.toMillis?x.createdAt.toMillis():null};}).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
      return response(200,{success:true,items});
    }

    if (action === "adminReviewTaskSubmission") {
      const id = typeof data.submissionId === "string" ? data.submissionId.trim() : "";
      const status = data.status;
      const reason = validateReason(data.reason);
      if (!id || id.length > 128 || !["VERIFIED","REJECTED"].includes(status)) throw new Error("Invalid task review request.");
      const submissionRef = db.collection("taskSubmissions").doc(id);
      const earningRef = db.collection("verifiedTaskEarnings").doc("submission_"+id);
      const auditRef = db.collection("adminAuditLogs").doc();
      let rewardCoins = 0;
      await db.runTransaction(async tx=>{
        const sub = await tx.get(submissionRef);
        if (!sub.exists) throw new Error("Task submission not found.");
        const x=sub.data();
        if (x.status !== "PENDING") throw new Error("This submission was already reviewed.");
        if (status === "VERIFIED") {
          const rupees = Number(x.rewardRupees)||0;
          rewardCoins = rupees * 20;
          const walletRef = db.collection("wallets").doc(x.uid);
          const wallet = await tx.get(walletRef);
          const before = wallet.exists ? Number(wallet.data().balanceCoins)||0 : 0;
          if (!Number.isSafeInteger(rewardCoins) || !Number.isSafeInteger(before+rewardCoins)) throw new Error("Invalid reward balance.");
          tx.set(walletRef,{balanceCoins:before+rewardCoins,updatedAt:FieldValue.serverTimestamp()},{merge:true});
          tx.create(earningRef,{uid:x.uid,amountRupees:rupees,taskName:x.taskName||"Task",taskReference:"submission:"+id,dateKey:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()),status:"VERIFIED",verifiedBy:decoded.uid,reason,createdAt:FieldValue.serverTimestamp()});
          tx.create(db.collection("coinLedger").doc("task_"+id),{targetUid:x.uid,amount:rewardCoins,direction:"ADD",balanceBefore:before,balanceAfter:before+rewardCoins,reason:"Verified task: "+(x.taskName||"Task"),adminUid:decoded.uid,createdAt:FieldValue.serverTimestamp()});
        }
        tx.update(submissionRef,{status,reviewReason:reason,reviewedBy:decoded.uid,reviewedAt:FieldValue.serverTimestamp(),rewardCoins});
        tx.create(auditRef,{action:"TASK_SUBMISSION_"+status,target:id,targetUid:x.uid,amount:rewardCoins,reason,adminUid:decoded.uid,createdAt:FieldValue.serverTimestamp()});
      });
      return response(200,{success:true,status,rewardCoins});
    }

    if (action === "adminListFeedback") {
      const snap = await db.collection("feedback").limit(300).get();
      const items = snap.docs.map(d=>{const x=d.data();return {id:d.id,uid:x.uid||"",category:x.category||"Other",message:x.message||"",status:x.status||"OPEN",createdAt:x.createdAt&&x.createdAt.toMillis?x.createdAt.toMillis():null};}).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
      return response(200,{success:true,items});
    }

    if (action === "adminSendNotification") {
      const title = typeof data.title === "string" ? data.title.trim() : "";
      const message = typeof data.message === "string" ? data.message.trim() : "";
      const uid = typeof data.uid === "string" ? data.uid.trim() : "";
      if (title.length < 2 || title.length > 100 || message.length < 2 || message.length > 1000) throw new Error("Enter a valid notification title and message.");
      if (uid) await firebase.auth().getUser(uid);
      const ref = db.collection("userNotifications").doc();
      await ref.set({title,message,uid:uid||null,audience:uid?"USER":"ALL",readBy:[],createdBy:decoded.uid,createdAt:FieldValue.serverTimestamp()});
      await db.collection("adminAuditLogs").add({action:"NOTIFICATION_SENT",target:uid||"ALL",reason:validateReason(data.reason),adminUid:decoded.uid,createdAt:FieldValue.serverTimestamp()});
      return response(200,{success:true,notificationId:ref.id});
    }

    if (action === "adminListAgentOrders" || action === "adminSetAgentOrderStatus") {
      if (action === "adminListAgentOrders") {
        const snap=await db.collection("agentOrders").limit(300).get();
        return response(200,{success:true,orders:snap.docs.map(d=>{const x=d.data();return {id:d.id,uid:x.uid||"",agents:x.agents,priceRupees:x.priceRupees,status:x.status||"PENDING_PAYMENT"};})});
      }
      const id=typeof data.orderId==="string"?data.orderId.trim():"";
      const status=data.status,reason=validateReason(data.reason);
      if(!id||!["APPROVED","REJECTED","PENDING_PAYMENT"].includes(status))throw new Error("Invalid agent order update.");
      const ref=db.collection("agentOrders").doc(id);
      await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists)throw new Error("Agent order not found.");tx.update(ref,{status,reviewReason:reason,reviewedBy:decoded.uid,updatedAt:FieldValue.serverTimestamp()});tx.create(db.collection("adminAuditLogs").doc(),{action:"AGENT_ORDER_"+status,target:id,targetUid:snap.data().uid||"",reason,adminUid:decoded.uid,createdAt:FieldValue.serverTimestamp()});});
      return response(200,{success:true,status});
    }

    return response(400, { error: "Unknown action." });

  } catch (error) {
    console.error("Admin API error:", error);
    return response(400, {
      error: error.message || "Server error."
    });
  }
};
