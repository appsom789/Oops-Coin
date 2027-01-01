import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { requireAdmin, json } from "./_lib/admin-auth.mjs";

const MAX_TITLE = 100;
const MAX_MESSAGE = 1000;

export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { ok:false, error:"method-not-allowed" });
  try {
    const { app, admin } = await requireAdmin(event);
    let body;
    try { body = JSON.parse(event.body || "{}"); }
    catch { return json(400, { ok:false, error:"invalid-json" }); }

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const audience = body.audience;
    const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
    if (!title || title.length > MAX_TITLE) return json(400, { ok:false, error:"title-required-max-100" });
    if (!message || message.length > MAX_MESSAGE) return json(400, { ok:false, error:"message-required-max-1000" });
    if (!["all","user"].includes(audience)) return json(400, { ok:false, error:"invalid-audience" });
    if (audience === "user" && !/^[A-Za-z0-9_-]{10,128}$/.test(targetUid)) return json(400, { ok:false, error:"valid-target-uid-required" });
    if (body.confirm !== true) return json(400, { ok:false, error:"confirmation-required" });

    const db = getFirestore(app);
    if (audience === "user") {
      await getAuthUser(targetUid, app);
    }
    const ref = await db.collection("appNotifications").add({
      title, message, audience,
      targetUid: audience === "user" ? targetUid : null,
      status: "published",
      createdAt: FieldValue.serverTimestamp(),
      createdBy: admin.uid,
      createdByEmail: admin.email,
      channel: "in_app"
    });
    await db.collection("adminAuditLogs").add({
      action: "notification-published",
      target: audience === "all" ? "all-users" : targetUid,
      actorUid: admin.uid,
      actorEmail: admin.email,
      reason: "Admin published an in-app notification",
      notificationId: ref.id,
      createdAt: FieldValue.serverTimestamp(),
      status: "success"
    });
    return json(200, { ok:true, notificationId:ref.id, status:"published", channel:"in_app" });
  } catch (error) {
    return json(error.statusCode || 500, { ok:false, error:error.message || "notification-publish-failed" });
  }
}

async function getAuthUser(uid, app) {
  const { getAuth } = await import("firebase-admin/auth");
  return getAuth(app).getUser(uid);
}
