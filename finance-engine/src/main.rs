#![forbid(unsafe_code)]
use captable_finance::{calculate, Model, Plan, Result};
use fs2::FileExt;
use serde::{Deserialize, Serialize};
use std::{fs::{self, File, OpenOptions}, io::{Read, Write}, path::{Path, PathBuf}, os::unix::fs::{DirBuilderExt, OpenOptionsExt}, time::{SystemTime, UNIX_EPOCH}};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request { command: String, company_id: String, actor_id: String, expected_revision: Option<u64>, plan: Option<Plan> }
#[derive(Debug, Serialize, Deserialize)]
struct Document { revision: u64, actor_id: String, saved_at: String, plan: Plan }
#[derive(Debug, Serialize)]
struct History { revision: u64, label: String, equity_value: String, currency: String, saved_at: String, reference: String }
#[derive(Debug, Serialize)]
struct Response { document: Option<Document>, model: Option<Model>, history: Vec<History> }

fn valid_id(id: &str) -> bool { !id.is_empty() && id.len() <= 100 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') }
fn io_error(e: std::io::Error) -> String { format!("Planning store unavailable: {}", e.kind()) }
fn revisions(dir: &Path) -> Result<Vec<u64>> {
    let mut result = Vec::new();
    for row in fs::read_dir(dir).map_err(io_error)? {
        let name = row.map_err(io_error)?.file_name().to_string_lossy().to_string();
        if let Some(revision) = name.strip_prefix("revision-").and_then(|n| n.strip_suffix(".json")) {
            result.push(revision.parse::<u64>().map_err(|_| "Invalid revision file")?);
        }
    }
    result.sort_unstable(); Ok(result)
}
fn filename(dir: &Path, revision: u64) -> PathBuf { dir.join(format!("revision-{revision:010}.json")) }
fn read_document(dir: &Path, revision: u64) -> Result<Document> {
    let bytes = fs::read(filename(dir, revision)).map_err(io_error)?;
    let doc: Document = serde_json::from_slice(&bytes).map_err(|_| "Planning history is corrupt; restore from backup")?;
    if doc.revision != revision { return Err("Revision integrity error".into()); }
    Ok(doc)
}
fn execute(root: &Path, request: Request) -> Result<Response> {
    if !valid_id(&request.company_id) || !valid_id(&request.actor_id) { return Err("Invalid company or actor identity".into()); }
    if !["get", "save", "preview"].contains(&request.command.as_str()) { return Err("Unknown planning command".into()); }
    // Validate before touching persistence, including preview calls.
    let preview = match &request.plan { Some(plan) => Some(calculate(plan)?), None => None };
    if request.command == "preview" { return Ok(Response { document: None, model: Some(preview.ok_or("Plan required")?), history: vec![] }); }
    let dir = root.join(&request.company_id);
    fs::DirBuilder::new().recursive(true).mode(0o700).create(&dir).map_err(io_error)?;
    let lock = OpenOptions::new().read(true).write(true).create(true).truncate(false).mode(0o600).open(dir.join(".lock")).map_err(io_error)?;
    if request.command == "save" { lock.lock_exclusive().map_err(io_error)?; } else { FileExt::lock_shared(&lock).map_err(io_error)?; }
    let mut versions = revisions(&dir)?;
    let latest = versions.last().copied().unwrap_or(0);
    let current = if request.command == "save" {
        if request.expected_revision != Some(latest) { return Err("Revision conflict: reload the latest scenario before saving".into()); }
        let doc = Document { revision: latest.checked_add(1).ok_or("Revision overflow")?, actor_id: request.actor_id, saved_at: SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "Invalid system clock")?.as_secs().to_string(), plan: request.plan.ok_or("Plan required")? };
        let tmp = dir.join(format!(".pending-{}", std::process::id()));
        let result = (|| -> Result<()> {
            let mut file = OpenOptions::new().write(true).create_new(true).mode(0o600).open(&tmp).map_err(io_error)?;
            file.write_all(&serde_json::to_vec(&doc).map_err(|_| "Cannot encode plan")?).map_err(io_error)?;
            file.sync_all().map_err(io_error)?;
            // Link atomically and refuse to overwrite any previously recorded revision.
            fs::hard_link(&tmp, filename(&dir, doc.revision)).map_err(io_error)?;
            File::open(&dir).map_err(io_error)?.sync_all().map_err(io_error)?;
            Ok(())
        })();
        let _ = fs::remove_file(tmp);
        result?;
        versions.push(doc.revision);
        Some(doc)
    } else if latest > 0 { Some(read_document(&dir, latest)?) } else { None };
    let model = current.as_ref().map(|doc| calculate(&doc.plan)).transpose()?;
    let mut history = Vec::new();
    for rev in versions.iter().rev().take(20) {
        let doc = read_document(&dir, *rev)?;
        history.push(History { revision: *rev, label: doc.plan.label.clone(), equity_value: calculate(&doc.plan)?.equity_value, currency: doc.plan.currency, saved_at: doc.saved_at, reference: doc.plan.reference });
    }
    Ok(Response { document: current, model, history })
}
fn run() -> Result<Response> {
    let mut input = String::new();
    std::io::stdin().take(262145).read_to_string(&mut input).map_err(io_error)?;
    if input.len() > 262144 { return Err("Request too large".into()); }
    let request: Request = serde_json::from_str(&input).map_err(|e| format!("Invalid request: {e}"))?;
    let root = std::env::var("CAPTABLE_FINANCE_DATA_DIR").map_err(|_| "Planning data directory not configured")?;
    if !Path::new(&root).is_absolute() { return Err("Planning data directory must be absolute".into()); }
    execute(Path::new(&root), request)
}
fn main() {
    match run() {
        Ok(response) => println!("{}", serde_json::to_string(&response).expect("serializable response")),
        Err(error) => { println!("{}", serde_json::json!({ "error": error })); std::process::exit(1); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    fn root() -> PathBuf {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/test-data");
        let path = base.join(format!("{}-{}", std::process::id(), SEQUENCE.fetch_add(1, Ordering::SeqCst)));
        fs::create_dir_all(&path).unwrap(); path
    }
    fn plan() -> Plan { serde_json::from_str(r#"{"label":"Test","currency":"USD","start_month":"2026-12","reference":"QA only","opening_cash":"100","valuation_method":"equity_estimate","equity_estimate":"1000","annual_revenue":"0","revenue_multiple":"0","debt":"0","target_raise":"0","committed_raise":"0","raise_fees":"0","close_month":"","months":[{"month":"2026-12","receipts":"0","payments":"10"}]}"#).unwrap() }
    fn request(company: &str, revision: u64) -> Request { Request { command: "save".into(), company_id: company.into(), actor_id: "test-user".into(), expected_revision: Some(revision), plan: Some(plan()) } }
    #[test] fn tenant_isolation_and_history() { let root=root(); execute(&root,request("one",0)).unwrap();execute(&root,request("one",1)).unwrap(); let r=execute(&root,Request {command:"get".into(),plan:None,..request("two",0)}).unwrap();assert!(r.document.is_none());let r=execute(&root,Request {command:"get".into(),plan:None,..request("one",0)}).unwrap();assert_eq!(r.history.len(),2);assert_eq!(r.document.unwrap().revision,2); }
    #[test] fn stale_write_rejected() { let root=root();execute(&root,request("one",0)).unwrap();assert!(execute(&root,request("one",0)).unwrap_err().contains("conflict")); }
    #[test] fn traversal_rejected() { assert!(!valid_id("../other"));assert!(!valid_id("/other"));assert!(!valid_id(""));assert!(valid_id("company_1-abc")); }
    #[test] fn corrupt_history_fails_closed() { let root=root();execute(&root,request("one",0)).unwrap();fs::write(filename(&root.join("one"),1),"broken").unwrap();assert!(execute(&root,Request {command:"get".into(),plan:None,..request("one",0)}).is_err()); }
    #[test] fn preview_does_not_persist() { let root=root();let r=execute(&root,Request {command:"preview".into(),..request("one",0)}).unwrap();assert!(r.model.is_some());assert!(!root.join("one").exists()); }
    #[test] fn concurrent_save_has_one_winner() { let root=root();let a=root.clone();let b=root.clone();let x=std::thread::spawn(move||execute(&a,request("one",0)).is_ok());let y=std::thread::spawn(move||execute(&b,request("one",0)).is_ok());assert_ne!(x.join().unwrap(),y.join().unwrap()); }
}
