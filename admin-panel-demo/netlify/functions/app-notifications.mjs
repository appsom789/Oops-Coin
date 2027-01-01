import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getAdminApp, json } from "./_lib/admin-auth.mjs";

export async function handler(event) {
  if (event.httpMethod !== "GET") return json(405, { ok:false, error:"method-not-allowed" });
  try {
    const header = event.headers?.authorization || event.headers?.Authorization || "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return json(401, { ok:false, error:"missing-user-token" });
    const app = getAdminApp();
    const decoded = await getAuth(app).verifyIdToken(match[1], true);
    const db = getFirestore(app);
    const [broadcasts, personal] = await Promise.all([
      db.collection("appNotifications").where("audience","==","all").limit(50).get(),
      db.collection("appNotifications").where("targetUid","==",decoded.uid).limit(50).get()
    ]);
    const unique = new Map();
    for (const doc of [...broadcasts.docs, ...personal.docs]) {
      const x = doc.data();
      unique.set(doc.id, {
        id:doc.id, title:x.title || "", message:x.message || "",
        createdAt:x.createdAt?.toDate?.().toISOString?.() || null,
        createdAtMs:x.createdAt?.toMillis?.() || 0,
        status:x.status || "published"
      });
    }
    const notifications = [...unique.values()]
      .sort((a,b)=>b.createdAtMs-a.createdAtMs)
      .slice(0,50)
      .map(({createdAtMs,...x})=>x);
    return json(200,{ok:true,notifications});
  } catch (error) {
    return json(error.statusCode || 401,{ok:false,error:"notification-inbox-unavailable"});
  }
}
