import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { requireAdmin, json } from "./_lib/admin-auth.mjs";

export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "method-not-allowed" });
  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return json(400, { ok: false, error: "invalid-json" }); }

  const uid = typeof body.uid === "string" ? body.uid.trim() : "";
  const action = body.action;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!uid || uid.length > 128 || !["ban", "unban"].includes(action) ||
      reason.length < 5 || reason.length > 500 || body.confirm !== true) {
    return json(400, { ok: false, error: "uid-action-reason-and-confirmation-required" });
  }

  let auditRef;
  try {
    const { app, admin } = await requireAdmin(event);
    if (uid === admin.uid) return json(400, { ok: false, error: "cannot-change-own-admin-account" });

    const db = getFirestore(app);
    const targetAdmin = await db.doc("admins/" + uid).get();
    if (targetAdmin.exists && targetAdmin.data()?.role === "admin" && targetAdmin.data()?.active === true) {
      return json(403, { ok: false, error: "cannot-change-active-admin-account" });
    }

    const auth = getAuth(app);
    const target = await auth.getUser(uid);
    const disabled = action === "ban";
    if (target.disabled === disabled) {
      return json(409, { ok: false, error: disabled ? "account-already-disabled" : "account-already-enabled" });
    }

    auditRef = db.collection("adminAuditLogs").doc();
    await auditRef.set({
      actorUid: admin.uid,
      actorEmail: admin.email,
      targetUid: uid,
      action: disabled ? "USER_BAN_REQUESTED" : "USER_UNBAN_REQUESTED",
      reason,
      before: { disabled: target.disabled === true },
      after: { disabled },
      status: "requested",
      createdAt: FieldValue.serverTimestamp()
    });

    await auth.updateUser(uid, { disabled });
    try {
      await auditRef.update({
        action: disabled ? "USER_BANNED" : "USER_UNBANNED",
        status: "success",
        completedAt: FieldValue.serverTimestamp()
      });
    } catch {
      return json(500, { ok: false, error: "account-updated-audit-completion-pending", disabled });
    }

    return json(200, { ok: true, uid, disabled, action: disabled ? "banned" : "unbanned" });
  } catch (error) {
    if (auditRef) {
      try {
        await auditRef.update({
          status: "failed",
          failureCode: String(error?.code || error?.message || "unknown").slice(0, 120),
          completedAt: FieldValue.serverTimestamp()
        });
      } catch {}
    }
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 400;
    const safe = ["firebase-admin-environment-not-configured","missing-admin-token",
      "admin-inactive-or-invalid-role","auth/user-not-found"].includes(error?.message)
      ? error.message : "user-action-failed";
    return json(status, { ok: false, error: safe });
  }
}
