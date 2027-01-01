import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { requireAdmin, json } from "./_lib/admin-auth.mjs";
const KEYS=["Offerwall Tasks","Ads Tasks","Bot Tasks","High Payout Tasks","Course Offers","LinkedIn Rent & Earn"];
export async function handler(event){
 if(event.httpMethod!=="POST")return json(405,{ok:false,error:"method-not-allowed"});
 let b;try{b=JSON.parse(event.body||"{}")}catch{return json(400,{ok:false,error:"invalid-json"})}
 const name=typeof b.name==="string"?b.name:"",enabled=b.enabled,reason=typeof b.reason==="string"?b.reason.trim():"";
 if((name!=="ALL"&&!KEYS.includes(name))||typeof enabled!=="boolean"||reason.length<5||reason.length>500||b.confirm!==true)return json(400,{ok:false,error:"valid-task-state-reason-and-confirmation-required"});
 try{const {app,admin}=await requireAdmin(event),db=getFirestore(app),cfg=db.doc("adminConfig/taskControls"),audit=db.collection("adminAuditLogs").doc();
 const tasks=await db.runTransaction(async tx=>{const snap=await tx.get(cfg),prior=snap.exists&&snap.data().tasks?snap.data().tasks:{},next=Object.fromEntries(KEYS.map(k=>[k,typeof prior[k]==="boolean"?prior[k]:true])),targets=name==="ALL"?KEYS:[name];targets.forEach(k=>next[k]=enabled);tx.set(cfg,{tasks:next,updatedAt:FieldValue.serverTimestamp(),updatedBy:admin.uid},{merge:true});tx.create(audit,{actorUid:admin.uid,actorEmail:admin.email,action:enabled?"TASKS_RESTORED":"TASKS_STOPPED",target:name,reason,before:Object.fromEntries(targets.map(k=>[k,prior[k]??true])),after:Object.fromEntries(targets.map(k=>[k,enabled])),status:"success",createdAt:FieldValue.serverTimestamp()});return next});
 return json(200,{ok:true,tasks});
 }catch(e){const status=Number.isInteger(e.statusCode)?e.statusCode:401,safe=["firebase-admin-environment-not-configured","missing-admin-token","admin-inactive-or-invalid-role"].includes(e.message)?e.message:"task-action-failed";return json(status,{ok:false,error:safe})}
}
