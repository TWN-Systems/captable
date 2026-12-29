import {useState,useEffect} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {request} from "./bridge.jsx";
export default function Developer({company}){
 const q=useQuery({queryKey:["developer"],queryFn:()=>request("developer")});
 const qc=useQueryClient();
 const [read,setRead]=useState(false),[draft,setDraft]=useState(false);
 const [attempt,setAttempt]=useState(null);
 useEffect(()=>{if(q.data){setRead(q.data.grant.read);setDraft(q.data.grant.draft)}},[q.data?.grant.revision]);
 const save=useMutation({mutationFn:input=>request("developer",input),onSuccess:()=>{setAttempt(null);qc.invalidateQueries({queryKey:["developer"]});}});
 const submit=(r,d)=>{
   const next=attempt&&attempt.read===r&&attempt.draft===d&&attempt.expectedRevision===q.data.grant.revision?attempt:{requestId:crypto.randomUUID(),expectedRevision:q.data.grant.revision,read:r,draft:d};
   setAttempt(next);save.mutate(next);
 };
 return <section className="space-y-4 max-w-3xl">
  <header><h1 className="text-2xl font-semibold">Developer</h1><p className="text-muted-foreground">Connect an MCP client to this company with your verified identity.</p></header>
  {q.error?<p role="alert">{q.error.message}</p>:!q.data?<p>Loading developer access…</p>:<>
   <div className="rounded border p-4 space-y-2"><h2 className="font-medium">Workspace identity</h2><p>Company ID: <code className="break-all">{q.data.companyId}</code></p><p>Signed Cloudflare Access credentials are issued by your identity provider. The permissions below determine what those credentials can do in this company; no reusable plaintext API key is stored here.</p></div>
   <div className="rounded border p-4 space-y-4">
    <h2 className="font-medium">Scoped MCP access</h2>
    <label className="flex gap-2 items-start"><input type="checkbox" checked={read} disabled={!q.data.configured.read&&!read} onChange={e=>setRead(e.target.checked)}/><span>Read workspace, documents receipts, equity summaries and audits. <br/><code className="break-all">{q.data.endpoints.read}</code>{!q.data.configured.read&&<p>Read Access audience not configured.</p>}</span></label>
    <label className="flex gap-2 items-start"><input type="checkbox" checked={draft} disabled={!q.data.configured.draft&&!draft} onChange={e=>setDraft(e.target.checked)}/><span>Create or edit private task and company-update drafts only. <br/><code className="break-all">{q.data.endpoints.draft}</code>{!q.data.configured.draft&&<p>Draft Access audience not configured.</p>}</span></label>
    <p>In your MCP client, enter the enabled endpoint, complete Access login, and use the displayed company ID in each tool call. No securities posting, signature, billing, invitation or delivery tools are granted.</p>
    <p>Current grant: read {q.data.grant.read?"enabled":"disabled"}; draft {q.data.grant.draft?"enabled":"disabled"}.</p>
    <div className="flex flex-wrap gap-2"><button className="rounded border px-3 py-2" type="button" disabled={save.isPending||(read===q.data.grant.read&&draft===q.data.grant.draft)} onClick={()=>submit(read,draft)}>Save access grant</button><button className="rounded border px-3 py-2" type="button" disabled={save.isPending||(!q.data.grant.read&&!q.data.grant.draft)} onClick={()=>submit(false,false)}>Revoke all scoped access</button></div>
    {save.error&&<p role="alert">{save.error.message}</p>}{save.isSuccess&&<p role="status">Access grant saved.</p>}
   </div>
  </>}
 </section>;
}
