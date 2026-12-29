// Package the same two release modules for a Workers v4 multipart upload.
// No account login, remote calls or production credentials required.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const file = resolve(process.argv[2] || "wrangler.example.jsonc");
const config = JSON.parse(readFileSync(file, "utf8"));
if (config.workers_dev !== false || config.preview_urls !== false)
 throw Error("Public preview settings must be disabled");
if (!["preview","import","live"].includes(config.vars.MODE))
 throw Error("Missing mode");
if (config.vars.MODE !== "preview" && (!config.vars.COMPANY_ID || config.vars.COMPANY_ID==="unassigned"))
 throw Error("Bind a legal company first");
const bindings = Object.entries(config.vars).map(([name,text])=>({type:"plain_text",name,text}));
bindings.push({type:"durable_object_namespace",name:"BOOKS",class_name:"CompanyBook"});
for(const bucket of config.r2_buckets||[]){
 if(bucket.binding!=="SNAPSHOTS"||!bucket.bucket_name)throw Error("Unexpected bucket");
 bindings.push({type:"r2_bucket",name:"SNAPSHOTS",bucket_name:bucket.bucket_name});
}
const metadata={main_module:"worker.mjs",compatibility_date:config.compatibility_date,bindings};
if(process.argv.includes("--initial"))metadata.migrations={new_tag:"v1",steps:[{new_sqlite_classes:["CompanyBook"]}]};
const form=new FormData();
form.append("metadata",new Blob([JSON.stringify(metadata)],{type:"application/json"}));
const hashes={};
for(const [name,type] of [["worker.mjs","application/javascript+module"],["captable_edge_bg.wasm","application/wasm"]]){
 const bytes=readFileSync("build/"+name);
 hashes[name]=createHash("sha256").update(bytes).digest("hex");
 form.append(name,new Blob([bytes],{type}),name);
}
const body=new Response(form);
for(const [name,data] of [["upload.bin",new Uint8Array(await body.arrayBuffer())],["content-type.txt",body.headers.get("content-type")],["sha256.json",JSON.stringify(hashes,null,2)]]){
 writeFileSync("build/"+name,data,{mode:0o600});
}
console.log(hashes);
