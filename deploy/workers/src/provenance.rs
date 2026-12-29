//! Bounded optional planning provenance. Shape and exact cash arithmetic are
//! admitted, not source authenticity, accounting recognition, or completeness.
//! The caller supplies an already authorized company; this does not authorize it.
use crate::finance::{amount, calculate, decimal, Plan};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

const MAX_INPUT: usize = 131_072;
const MAX_LINES: usize = 256;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
enum Flow {
    Receipts,
    Payments,
    OtherFunding,
}
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
enum Classification {
    Modeled,
    Committed,
    Settled,
}
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
enum SourceKind {
    Assumption,
    CrmOpportunity,
    Invoice,
    ProviderInvoice,
    Settlement,
    NonEquityFundingAgreement,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct SourceRef {
    company_id: String,
    kind: SourceKind,
    id: String,
    revision: String,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Line {
    month: String,
    currency: String,
    flow: Flow,
    classification: Classification,
    amount: String,
    source: SourceRef,
    linked_source: Option<SourceRef>,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    company_id: String,
    currency: String,
    lines: Vec<Line>,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Request {
    plan: Plan,
    evidence: Manifest,
}

fn opaque(s: &str, max: usize) -> bool {
    !s.is_empty()
        && s.len() <= max
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn source_ok(r: &SourceRef, company: &str) -> bool {
    r.company_id == company && opaque(&r.id, 128) && opaque(&r.revision, 128)
}
fn related_kind(flow: Flow) -> SourceKind {
    match flow {
        Flow::Receipts => SourceKind::Invoice,
        Flow::Payments => SourceKind::ProviderInvoice,
        Flow::OtherFunding => SourceKind::NonEquityFundingAgreement,
    }
}
fn admissible(line: &Line) -> bool {
    match line.classification {
        Classification::Modeled => {
            line.linked_source.is_none()
                && (line.source.kind == SourceKind::Assumption
                    || line.source.kind == related_kind(line.flow)
                    || (line.flow == Flow::Receipts
                        && line.source.kind == SourceKind::CrmOpportunity))
        }
        Classification::Committed => {
            line.linked_source.is_none() && line.source.kind == related_kind(line.flow)
        }
        Classification::Settled => {
            line.source.kind == SourceKind::Settlement
                && line
                    .linked_source
                    .as_ref()
                    .is_some_and(|r| r.kind == related_kind(line.flow))
        }
    }
}
fn add_to<K: Ord>(m: &mut BTreeMap<K, i128>, key: K, v: i128) -> Result<(), String> {
    let n = m.entry(key).or_insert(0);
    *n = n.checked_add(v).ok_or("Evidence total overflow")?;
    Ok(())
}

/// Explicit forecast-only companion. All source identity/classification/link
/// values are assertions supplied by the caller. No external source is read.
pub fn forecast_with_provenance(company: &str, raw: &str) -> Result<Value, String> {
    if company == "unassigned" || !opaque(company, 100) || raw.len() > MAX_INPUT {
        return Err("Invalid company or oversized provenance".into());
    }
    let req: Request = serde_json::from_str(raw).map_err(|_| "Invalid provenance format")?;
    let model = calculate(&req.plan)?;
    let m = &req.evidence;
    if m.company_id != company || m.currency != req.plan.currency || m.lines.len() > MAX_LINES {
        return Err("Invalid evidence company, currency or line count".into());
    }

    let mut primary = BTreeSet::new();
    let mut linked = BTreeMap::new();
    let mut sums = BTreeMap::new();
    let mut class_sums = BTreeMap::new();
    let months: BTreeSet<&str> = req.plan.months.iter().map(|r| r.month.as_str()).collect();
    for line in &m.lines {
        if !months.contains(line.month.as_str())
            || line.currency != m.currency
            || !source_ok(&line.source, company)
            || !admissible(line)
        {
            return Err("Invalid evidence line scope or source kind".into());
        }
        let key = (line.source.kind, line.source.id.as_str());
        // One primary source can contribute once, independent of its claimed revision.
        // Split allocations require a separate amount-bound allocation contract.
        if !primary.insert(key) {
            return Err("Duplicate primary evidence source".into());
        }
        if let Some(r) = &line.linked_source {
            if !source_ok(r, company) {
                return Err("Invalid linked evidence scope".into());
            }
            let key = (r.kind, r.id.as_str());
            if let Some(prior) = linked.insert(key, r.revision.as_str()) {
                if prior != r.revision {
                    return Err("Conflicting linked evidence revisions".into());
                }
            }
        }
        let v = amount(&line.amount)?;
        if v <= 0 {
            return Err("Evidence lines must be positive".into());
        }
        add_to(&mut sums, (line.month.as_str(), line.flow), v)?;
        add_to(
            &mut class_sums,
            (line.month.as_str(), line.flow, line.classification),
            v,
        )?;
    }
    // A face-value invoice/commitment plus its settlement would double count
    // cash until an authoritative outstanding-allocation model exists.
    if linked.keys().any(|k| primary.contains(k)) {
        return Err("Linked source is also a primary cash line".into());
    }
    for row in &req.plan.months {
        for (flow, text) in [
            (Flow::Receipts, &row.receipts),
            (Flow::Payments, &row.payments),
            (Flow::OtherFunding, &row.other_funding),
        ] {
            let actual = sums.get(&(row.month.as_str(), flow)).copied().unwrap_or(0);
            if actual != amount(text)? {
                return Err("Evidence does not cover exact monthly cash totals".into());
            }
        }
    }
    let totals: Vec<_> = class_sums.into_iter().map(|((month, flow, classification), value)| {
        json!({"month":month,"flow":flow,"classification":classification,"amount":decimal(value)})
    }).collect();
    Ok(json!({
        "plan": req.plan,
        "model": model,
        "evidence": req.evidence,
        "evidence_admission": {
            "status": "shape_and_arithmetic_only",
            "source_authority_verified": false,
            "settlement_verified": false,
            "covers": "monthly_cash_lines_only",
            "classification_totals": totals,
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn source(kind: &str, id: &str, rev: &str) -> Value {
        json!({"company_id":"fixture-company","kind":kind,"id":id,"revision":rev})
    }
    fn request() -> Value {
        json!({
            "plan": {
                "label":"Synthetic evidence forecast","currency":"AUD","tax_basis":"not_recorded",
                "start_month":"2027-01","reference":"Synthetic manifest fixture","opening_cash":"1000",
                "valuation_method":"equity_estimate","equity_estimate":"1000","annual_revenue":"0",
                "revenue_multiple":"0","debt":"0","target_raise":"0","committed_raise":"0",
                "raise_fees":"0","close_month":"",
                "months":[{"month":"2027-01","receipts":"5.30","payments":"3.20","other_funding":"0"}]
            },
            "evidence":{
                "company_id":"fixture-company","currency":"AUD","lines":[
                    {"month":"2027-01","currency":"AUD","flow":"receipts","classification":"settled",
                     "amount":"0.10","source":source("settlement","payment1","v1"),"linked_source":source("invoice","invoice1","v1")},
                    {"month":"2027-01","currency":"AUD","flow":"receipts","classification":"settled",
                     "amount":"0.20","source":source("settlement","payment2","v1"),"linked_source":source("invoice","invoice1","v1")},
                    {"month":"2027-01","currency":"AUD","flow":"receipts","classification":"committed",
                     "amount":"3","source":source("invoice","invoice2","v1")},
                    {"month":"2027-01","currency":"AUD","flow":"receipts","classification":"modeled",
                     "amount":"2","source":source("crm_opportunity","opp1","v1")},
                    {"month":"2027-01","currency":"AUD","flow":"payments","classification":"modeled",
                     "amount":"3.20","source":source("assumption","cost1","v1")}
                ]
            }
        })
    }
    fn run(v: &Value) -> Result<Value, String> {
        forecast_with_provenance("fixture-company", &v.to_string())
    }
    #[test]
    fn exact_partial_settlement_and_classification_totals() {
        let v = run(&request()).unwrap();
        assert_eq!(v["model"]["closing_cash"], "1002.10");
        assert_eq!(v["evidence_admission"]["source_authority_verified"], false);
        assert_eq!(v["evidence_admission"]["settlement_verified"], false);
        let sums = v["evidence_admission"]["classification_totals"]
            .as_array()
            .unwrap();
        assert!(sums
            .iter()
            .any(|x| x["classification"] == "settled" && x["amount"] == "0.30"));
        assert!(sums
            .iter()
            .any(|x| x["classification"] == "committed" && x["amount"] == "3.00"));
        let old = crate::forecast(&request()["plan"].to_string()).unwrap();
        assert_eq!(v["model"], old["model"]);
    }
    #[test]
    fn foreign_outer_primary_linked_scope_refused() {
        let mut v = request();
        v["evidence"]["company_id"] = json!("other");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][0]["source"]["company_id"] = json!("other");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][0]["linked_source"]["company_id"] = json!("other");
        assert!(run(&v).is_err());
        assert!(forecast_with_provenance("other", &request().to_string()).is_err());
        assert!(forecast_with_provenance("unassigned", &request().to_string()).is_err());
    }
    #[test]
    fn duplicate_primary_even_changed_revision_and_link_conflict_refused() {
        let mut v = request();
        v["evidence"]["lines"][1]["source"] = source("settlement", "payment1", "v2");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][1]["linked_source"]["revision"] = json!("v2");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][2]["source"] = source("invoice", "invoice1", "v1");
        assert!(run(&v).is_err());
    }
    #[test]
    fn exact_totals_strict_period_currency_and_decimal_limits() {
        for (k, bad) in [
            ("amount", json!("0.001")),
            ("amount", json!("0")),
            ("amount", json!("0.11")),
            ("currency", json!("USD")),
            ("month", json!("2027-02")),
        ] {
            let mut v = request();
            v["evidence"]["lines"][0][k] = bad;
            assert!(run(&v).is_err(), "{k}");
        }
        let mut v = request();
        v["evidence"]["lines"].as_array_mut().unwrap().remove(2);
        assert!(run(&v).is_err());
    }
    #[test]
    fn unsupported_kind_claim_and_extra_fields_refused() {
        let mut v = request();
        v["evidence"]["lines"][0]["linked_source"] = Value::Null;
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][0]["classification"] = json!("committed");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][4]["source"]["kind"] = json!("credit_card_number");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][0]["source"]["payload"] = json!("not permitted");
        assert!(run(&v).is_err());
        let mut v = request();
        v["evidence"]["lines"][0]["source"]["id"] = json!("https://example.org");
        assert!(run(&v).is_err());
    }
    #[test]
    fn bounded_input_and_lines() {
        assert!(forecast_with_provenance("fixture-company", &" ".repeat(MAX_INPUT + 1)).is_err());
        let mut v = request();
        let line = v["evidence"]["lines"][0].clone();
        v["evidence"]["lines"] = json!(vec![line; MAX_LINES + 1]);
        assert!(v.to_string().len() <= MAX_INPUT);
        assert_eq!(
            run(&v).unwrap_err(),
            "Invalid evidence company, currency or line count"
        );
    }
}
