import { getFirestore } from "firebase-admin/firestore";
import { requireAdmin, json } from "./_lib/admin-auth.mjs";
const KEYS=["Offerwall Tasks","Ads Tasks","Bot Tasks","High Payout Tasks","Course Offers","LinkedIn Rent & Earn"];
export async function handler(event){
 if(event.httpMethod!=="GET")return json(405,{ok:false,error:"method-not-allowed"});
 try{const {app}=await requireAdmin(event),db=getFirestore(app),[cfg,logs]=await Promise.all([db.doc("adminConfig/taskControls").get(),db.collection("adminAuditLogs").orderBy("createdAt","desc").limit(100).get()]),stored=cfg.exists&&cfg.data().tasks?cfg.data().tasks:{},tasks=Object.fromEntries(KEYS.map(k=>[k,typeof stored[k]==="boolean"?stored[k]:true]));
 const auditLogs=logs.docs.map(s=>{const d=s.data();return{action:d.action||"ADMIN_ACTION",target:d.target||d.targetUid||"",actorUid:d.actorUid||"",actorEmail:d.actorEmail||"",reason:d.reason||"",createdAt:d.createdAt?.toDate?.().toISOString?.()||null}});
 return json(200,{ok:true,tasks,auditLogs});
 }catch(e){const status=Number.isInteger(e.statusCode)?e.statusCode:401,safe=["firebase-admin-environment-not-configured","missing-admin-token","admin-inactive-or-invalid-role"].includes(e.message)?e.message:"admin-controls-unavailable";return json(status,{ok:false,error:safe})}
}
