#[path = "../../../finance-engine/src/lib.rs"]
pub mod finance;
mod provenance;
pub use provenance::forecast_with_provenance;

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

pub fn forecast(raw: &str) -> Result<Value, String> {
    let plan: finance::Plan = serde_json::from_str(raw).map_err(|_| "Invalid plan")?;
    let model = finance::calculate(&plan)?;
    Ok(json!({"plan":plan, "model":model}))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Share {
    company_id: String,
    certificate_id: String,
    stakeholder_id: String,
    share_class_id: String,
    quantity: i32,
    status: Status,
}
#[derive(Deserialize)]
#[serde(rename_all = "UPPERCASE")]
enum Status {
    Active,
    Pending,
    Draft,
    Signed,
}

/// Native Nexus callers supply the authenticated company separately from the projection.
pub fn ownership(company: &str, raw: &str) -> Result<Value, String> {
    let shares: Vec<Share> = serde_json::from_str(raw).map_err(|_| "Invalid share projection")?;
    let mut seen = BTreeSet::new();
    let mut totals = BTreeMap::new();
    let mut total = 0u64;
    for row in shares {
        if company.is_empty()
            || row.company_id != company
            || row.quantity <= 0
            || [
                &row.certificate_id,
                &row.stakeholder_id,
                &row.share_class_id,
            ]
            .iter()
            .any(|id| id.trim().is_empty() || id.trim() != id.as_str() || id.len() > 128)
            || !seen.insert(row.certificate_id)
        {
            return Err("Invalid company, certificate or quantity".into());
        }
        if matches!(row.status, Status::Active) {
            let n = row.quantity as u64;
            total = total.checked_add(n).ok_or("Quantity overflow")?;
            *totals
                .entry((row.stakeholder_id, row.share_class_id))
                .or_insert(0u64) += n;
        }
    }
    let holdings:Vec<_>=totals.into_iter().map(|((holder,class),n)|json!({"stakeholderId":holder,"shareClassId":class,"quantity":n.to_string()})).collect();
    Ok(json!({"activeShares":total.to_string(),"holdings":holdings}))
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn evaluate(company: &str, operation: &str, raw: &str) -> String {
    let result = match operation {
        "forecast" => forecast(raw),
        "forecast_with_provenance" => forecast_with_provenance(company, raw),
        "ownership" => ownership(company, raw),
        _ => Err("Unsupported operation".into()),
    };
    result
        .unwrap_or_else(|error| json!({"error":error}))
        .to_string()
}
