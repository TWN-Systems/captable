import {useEffect,useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {request} from "./bridge.jsx";

const button="rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50";
const primary="rounded-md bg-primary text-primary-foreground px-4 py-2 text-sm font-medium disabled:opacity-50";
const muted="text-sm text-muted-foreground";
const card="rounded-lg border p-4 space-y-3";
const prefix=()=>location.pathname.match(/^\/company\/[0-9a-f-]{36}(?:\/|$)/)?.[0]?.replace(/\/$/,"")||"/company";
function amount(value,currency){
  if(!Number.isSafeInteger(value)||!["aud","usd"].includes(String(currency).toLowerCase()))return "—";
  return new Intl.NumberFormat(undefined,{style:"currency",currency:currency.toUpperCase()}).format(value/100);
}
function date(seconds){return Number.isSafeInteger(seconds)?new Date(seconds*1000).toLocaleDateString():"—";}
function open(url,allowed){
  const u=new URL(url);
  if(u.protocol!=="https:"||u.hostname!==allowed||u.username||u.password||u.port)throw Error("Invalid provider link");
  location.assign(u.href);
}
function read(key){try{return JSON.parse(sessionStorage.getItem(key)||"null")}catch{return null}}
function save(key,intent){
  try{sessionStorage.setItem(key,JSON.stringify(intent));if(JSON.stringify(read(key))!==JSON.stringify(intent))throw Error();}
  catch{throw Error("Enable session storage to safely retry a checkout request.");}
}
const clear=key=>{try{sessionStorage.removeItem(key)}catch{}};
function Header({title,description}){return <header className="space-y-1"><h1 className="text-2xl font-semibold">{title}</h1><p className={muted}>{description}</p></header>;}
export function BillingPage({company}){
  const queryKey=["billing",prefix()];
  const q=useQuery({queryKey,queryFn:()=>request("billing"),retry:false,refetchOnWindowFocus:true}),qc=useQueryClient();
  const storageKey="captable-billing:v1:"+company.clientScope+":"+prefix();
  const [intent,setIntent]=useState(()=>read(storageKey));
  const [notice,setNotice]=useState("");
  const serverPending=q.data?.pendingCheckout;
  useEffect(()=>{if(q.data?.configured&&!serverPending&&q.data.subscriptions?.some(s=>!["canceled","incomplete_expired"].includes(s.status))){clear(storageKey);setIntent(null);}},[q.data,serverPending,storageKey]);
  const checkout=useMutation({mutationFn:async(priceId)=>{
    if(!company.clientScope)throw Error("Verified session scope unavailable; sign in again");
    let next=serverPending?{requestId:serverPending.requestId,priceId:serverPending.priceId}:read(storageKey);
    if(next&&next.priceId!==priceId)throw Error("Resume the existing checkout or explicitly start a different intent.");
    if(!next)next={requestId:crypto.randomUUID(),priceId};
    save(storageKey,next);setIntent(next);
    const result=await request("billing/checkout",next);
    open(result.url,"checkout.stripe.com");
  },onError:e=>{setNotice(e.message);qc.invalidateQueries({queryKey})}});
  const portal=useMutation({mutationFn:async()=>{
    const result=await request("billing/portal",{requestId:crypto.randomUUID()});
    open(result.url,"billing.stripe.com");
  },onError:e=>setNotice(e.message)});
  const busy=checkout.isPending||portal.isPending;
  const data=q.data;
  const visibleIntent=serverPending||intent;
  const reset=()=>{clear(storageKey);setIntent(null);setNotice("");qc.invalidateQueries({queryKey});};
  return <section className="space-y-5">
    <Header title="Billing" description="Manage your company’s subscription and invoices." />
    {q.error?<div role="alert" className={card}><p>{q.error.message}</p><button className={button} onClick={()=>q.refetch()}>Retry</button></div>:!data?<p>Loading billing…</p>:!data.configured?<div className={card}><h2 className="font-semibold">Billing is not connected</h2><p className={muted}>A payment provider and approved pricing catalogue have not been configured for this deployment. No invoice or subscription has been created here.</p><a className="underline text-sm" href={prefix()+"/fundraise/planning"}>Open financial planning</a></div>:<>
      <div className={card}><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">Subscription</h2><span className="rounded-full border px-2 py-1 text-xs font-medium">{data.mode==="sandbox"?"Sandbox · no real payments":"Live billing"}</span></div>
      {!data.subscriptions.length?<p className={muted}>No subscriptions recorded for this company.</p>:<ul className="space-y-2">{data.subscriptions.map(s=><li key={s.id} className="rounded border p-3"><p className="font-medium">{data.prices.find(p=>p.id===s.priceId)?.name||"Subscription"} · {s.status.replaceAll("_"," ")}</p><p className={muted}>{amount(s.amount,s.currency)}{s.interval?" / "+s.interval:""} · current period ends {date(s.periodEnd)}{s.cancelAtPeriodEnd?" · cancellation scheduled":""}</p></li>)}</ul>}
      <div className="flex flex-wrap gap-2">{data.customerRegistered&&<button className={button} disabled={busy} onClick={()=>{setNotice("");portal.mutate()}}>{portal.isPending?"Opening…":"Manage subscription and payment methods"}</button>}<button className={button} disabled={q.isFetching||busy} onClick={()=>q.refetch()}>Refresh status</button></div></div>
      <div className="space-y-3"><h2 className="font-semibold">Available plans</h2>
      {visibleIntent&&<div className={card}><p className="font-medium">{serverPending?"Checkout in progress":"Unconfirmed checkout request"}</p><p className={muted}>Retrying uses the same request and cannot start a duplicate subscription.</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||serverPending?.retryAllowed===false} onClick={()=>{setNotice("");checkout.mutate(visibleIntent.priceId)}}>Resume checkout</button>{!serverPending&&<button className={button} disabled={busy} onClick={reset}>Clear local request and refresh</button>}</div>{serverPending?.retryAllowed===false&&<p className={muted}>This interrupted request requires reconciliation by your provider administrator.</p>}</div>}
      {data.prices.length?<div className="grid gap-3 sm:grid-cols-2">{data.prices.map(p=><div key={p.id} className={card}><h3 className="font-medium">{p.name}</h3>{p.description&&<p className={muted}>{p.description}</p>}<p className="text-2xl font-semibold">{amount(p.amount,p.currency)}<span className={muted}> / {p.intervalCount===1?p.interval:p.intervalCount+" "+p.interval+"s"}</span></p><button className={primary} disabled={busy||!data.canCheckout||Boolean(visibleIntent)} onClick={()=>{setNotice("");checkout.mutate(p.id)}}>Continue to Stripe</button></div>)}</div>:<p className={muted}>No active recurring prices are available for this company’s currency.</p>}</div>
      <div className={card}><h2 className="font-semibold">Recent invoices</h2>{!data.invoices.length?<p className={muted}>No invoices are available.</p>:<ul className="divide-y">{data.invoices.map(i=><li key={i.id} className="py-3 flex flex-wrap justify-between gap-2"><div><p className="font-medium">{i.number||"Invoice"} · {i.status||"Unknown"}</p><p className={muted}>{date(i.created)} · {amount(i.amountDue,i.currency)} due · {amount(i.amountPaid,i.currency)} paid</p></div>{i.hostedUrl&&<a className="underline self-center text-sm" href={i.hostedUrl} target="_blank" rel="noreferrer">Open invoice</a>}</li>)}</ul>}{data.moreInvoices&&<p className={muted}>Open the billing portal for older invoices.</p>}</div>
      <div className={card}><h2 className="font-semibold">Recent provider receipts</h2>{data.events.length?<ul className="divide-y">{data.events.map((e,i)=><li key={e.resource+":"+e.received+":"+i} className="py-2 text-sm flex justify-between gap-2"><span>{e.type}</span><span className={muted}>{date(e.occurred)}</span></li>)}</ul>:<p className={muted}>No signed provider receipts yet.</p>}<p className={muted}>Stripe remains authoritative for subscription and invoice status. Refunds and disputes appear as receipts, not automatic equity or access changes.</p></div>
    </>}
    {notice&&<p role="alert" className="rounded-lg border p-3">{notice}</p>}
  </section>;
}

export function BankAccountsPage({company}){
  const q=useQuery({queryKey:["bank-accounts",prefix()],queryFn:()=>request("bank-accounts"),retry:false,refetchOnWindowFocus:true});
  const [notice,setNotice]=useState("");
  const manage=useMutation({mutationFn:async()=>open((await request("bank-accounts/manage",{requestId:crypto.randomUUID()})).url,"connect.stripe.com"),onError:e=>setNotice(e.message)});
  const data=q.data;
  return <section className="space-y-5"><Header title="Bank accounts" description="Review the company’s receiving accounts and manage them through its authorized payment provider."/>
    {q.error?<div role="alert" className={card}><p>{q.error.message}</p><button className={button} onClick={()=>q.refetch()}>Retry</button></div>:!data?<p>Loading bank accounts…</p>:!data.configured?<div className={card}><h2 className="font-semibold">Receiving accounts are not connected</h2><p className={muted}>No verified receiving-account provider has been mapped to this company. The subscription billing portal does not manage the company’s receiving accounts. Contact the workspace administrator to connect a supported provider.</p><a className="underline text-sm" href={prefix()+"/settings/billing"}>Open subscription billing</a></div>:<>
    <div className={card}><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">Provider connection</h2><span className="rounded-full border px-2 py-1 text-xs">{data.mode==="sandbox"?"Sandbox":"Live"}</span></div><p className={muted}>Provider payout capability: {data.payoutsEnabled?"enabled":"not enabled"}.</p><p className={muted}>This page does not initiate payouts, payments or bank transfers. Banking credentials are handled by the provider, not CapTable.</p>{data.canManage?<button className={primary} disabled={manage.isPending} onClick={()=>{setNotice("");manage.mutate()}}>{manage.isPending?"Opening…":"Manage accounts in Stripe Express"}</button>:<p className={muted}>Use your existing Stripe account administration to make changes.</p>}</div>
    <div className={card}><h2 className="font-semibold">Receiving accounts</h2>{data.accounts.length?<ul className="divide-y">{data.accounts.map(a=><li key={a.id} className="py-3"><p className="font-medium">{a.bankName||"Bank account"} · •••• {a.last4}</p><p className={muted}>{a.country} · {String(a.currency||"").toUpperCase()} · {a.status||"Unknown"}{a.primary?" · Primary currency account":""}</p></li>)}</ul>:<p className={muted}>The provider reports no receiving bank accounts.</p>}{data.more&&<p className={muted}>Use the provider dashboard to view additional accounts.</p>}</div></>}
    {notice&&<p role="alert" className="rounded border p-3">{notice}</p>}
  </section>;
}
