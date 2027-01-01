import { getFirestore } from "firebase-admin/firestore";
import { requireAdmin, json } from "./_lib/admin-auth.mjs";

export async function handler(event) {
  if (event.httpMethod !== "GET") return json(405, { ok:false, error:"method-not-allowed" });
  try {
    const { app } = await requireAdmin(event);
    const snap = await getFirestore(app).collection("appNotifications").orderBy("createdAt","desc").limit(50).get();
    const notifications = snap.docs.map(doc => {
      const x = doc.data();
      return {
        id: doc.id, title:x.title || "", message:x.message || "",
        audience:x.audience || "all", targetUid:x.targetUid || null,
        status:x.status || "published",
        createdAt:x.createdAt?.toDate?.().toISOString?.() || null,
        channel:x.channel || "in_app"
      };
    });
    return json(200, { ok:true, notifications });
  } catch (error) {
    return json(error.statusCode || 500, { ok:false, error:error.message || "notification-history-failed" });
  }
}
