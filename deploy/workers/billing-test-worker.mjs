// Isolated Worker test adapter. Its fixture identity header is NOT part of the
// production integration; production uses the existing signed Access boundary.
import {DurableObject} from "cloudflare:workers";
import {billingStore,serveBilling,serveBillingWebhook,serveBankAccounts} from "./billing.mjs";
export class BillingTestBook extends DurableObject{
 billing(command){return billingStore(this.ctx.storage,command);}
 ageFixtureCustomer(company){this.ctx.storage.sql.exec("UPDATE billing_customers SET started=? WHERE company=?",Date.now()-25*60*60*1000,company);return true;}
}
export default{async fetch(req,env){
 const route=new URL(req.url).pathname.slice(1);
 const ledger=()=>env.BOOKS.getByName("captable:billing:v1:test");
 if(route==="billing/webhook")return serveBillingWebhook(req,env,ledger);
 const identity={
  "fixture-a":{actor:"a",company:"one",role:"administrator",prefix:"/company"},
  "fixture-b":{actor:"b",company:"two",role:"owner",prefix:"/company/12345678-1234-4123-a123-123456789000"},
  "fixture-viewer":{actor:"v",company:"one",role:"viewer",prefix:"/company"},
  "fixture-unmapped":{actor:"u",company:"unmapped",role:"owner",prefix:"/company"},
 }[req.headers.get("fixture-identity")];
 if(!identity)return new Response("Forbidden",{status:403});
 const scoped={...env,COMPANY_ID:identity.company};
 if(route.startsWith("bank-accounts"))return serveBankAccounts(req,scoped,{actor:identity.actor,role:identity.role,route});
 return serveBilling(req,scoped,{actor:identity.actor,role:identity.role,route,ledger,companyPrefix:identity.prefix});
}};
