//! Company planning, not a ledger: exact scenario arithmetic and versioned assumptions.
//! No balances, payments or accounting entries are posted by this engine.
use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Month {
    pub month: String,
    pub receipts: String,
    pub payments: String,
    #[serde(default = "zero")]
    pub other_funding: String,
}
fn zero() -> String { "0".into() }
fn unknown_tax_basis() -> String { "not_recorded".into() }
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub label: String,
    pub currency: String,
    #[serde(default = "unknown_tax_basis")]
    pub tax_basis: String,
    pub start_month: String,
    pub reference: String,
    pub opening_cash: String,
    pub valuation_method: String,
    pub equity_estimate: String,
    pub annual_revenue: String,
    pub revenue_multiple: String,
    pub debt: String,
    pub target_raise: String,
    pub committed_raise: String,
    pub raise_fees: String,
    pub close_month: String,
    pub months: Vec<Month>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Projection {
    pub month: String,
    pub receipts: String,
    pub payments: String,
    pub operating_net: String,
    pub other_funding: String,
    pub closing_cash: String,
    pub financing: String,
    pub closing_cash_with_raise: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Model {
    pub currency: String,
    pub opening_cash: String,
    pub enterprise_value: Option<String>,
    pub equity_value: String,
    pub post_money: String,
    pub funding_gap: String,
    pub net_proceeds: String,
    pub new_investor_percent: String,
    pub existing_holder_percent: String,
    pub first_shortfall: Option<String>,
    pub first_shortfall_with_raise: Option<String>,
    pub lowest_cash: String,
    pub closing_cash: String,
    pub average_monthly_operating_net: String,
    pub projections: Vec<Projection>,
}

fn add(a: i128, b: i128) -> Result<i128> { a.checked_add(b).ok_or("Amount overflow".into()) }
fn sub(a: i128, b: i128) -> Result<i128> { a.checked_sub(b).ok_or("Amount overflow".into()) }
fn mul(a: i128, b: i128) -> Result<i128> { a.checked_mul(b).ok_or("Amount overflow".into()) }

/// Exact non-negative decimal input, at most two places; no exponent, sign or separators.
pub fn amount(value: &str) -> Result<i128> {
    if value.is_empty() || value.len() > 20 { return Err("Enter an amount with at most two decimal places".into()); }
    let mut parts = value.split('.');
    let whole = parts.next().unwrap_or("");
    let frac = parts.next();
    if parts.next().is_some() || whole.is_empty() || !whole.bytes().all(|c| c.is_ascii_digit()) {
        return Err("Amounts must be non-negative decimals without separators".into());
    }
    let cents = match frac {
        None => 0,
        Some(f) if !f.is_empty() && f.len() <= 2 && f.bytes().all(|c| c.is_ascii_digit()) =>
            f.parse::<i128>().map_err(|_| "Invalid decimal")? * if f.len() == 1 { 10 } else { 1 },
        _ => return Err("Amounts must have at most two decimal places".into()),
    };
    add(mul(whole.parse::<i128>().map_err(|_| "Amount too large")?, 100)?, cents)
}
/// Two-place decimal output; all monetary values leave Rust as strings.
pub fn decimal(value: i128) -> String {
    let magnitude = value.unsigned_abs();
    format!("{}{}.{:02}", if value < 0 { "-" } else { "" }, magnitude / 100, magnitude % 100)
}
fn month_index(value: &str) -> Result<i32> {
    if value.len() != 7 || value.as_bytes()[4] != b'-' || !value[..4].bytes().all(|c| c.is_ascii_digit()) || !value[5..].bytes().all(|c| c.is_ascii_digit()) {
        return Err("Month must be YYYY-MM".into());
    }
    let year = value[..4].parse::<i32>().map_err(|_| "Invalid year")?;
    let month = value[5..].parse::<i32>().map_err(|_| "Invalid month")?;
    if !(1900..=9999).contains(&year) || !(1..=12).contains(&month) { return Err("Invalid month".into()); }
    Ok(year * 12 + month - 1)
}
fn text(value: &str, label: &str) -> Result<()> {
    if value.trim().is_empty() || value.len() > 2000 { return Err(format!("{label} is required (maximum 2000 bytes)")); }
    Ok(())
}

pub fn calculate(plan: &Plan) -> Result<Model> {
    text(&plan.label, "Scenario name")?;
    text(&plan.reference, "Assumptions/source reference")?;
    if !["AUD", "USD"].contains(&plan.currency.as_str()) { return Err("Planning currently supports AUD or USD only".into()); }
    if plan.months.is_empty() || plan.months.len() > 24 { return Err("Provide between 1 and 24 consecutive forecast months".into()); }
    if !["inclusive", "exclusive", "not_applicable", "not_recorded"].contains(&plan.tax_basis.as_str()) { return Err("Choose a valid tax basis for the cash assumptions".into()); }
    let start = month_index(&plan.start_month)?;
    let cash = amount(&plan.opening_cash)?;
    let debt = amount(&plan.debt)?;
    let (enterprise, equity) = match plan.valuation_method.as_str() {
        "equity_estimate" => (None, amount(&plan.equity_estimate)?),
        "revenue_multiple" => {
            let enterprise = add(mul(amount(&plan.annual_revenue)?, amount(&plan.revenue_multiple)?)?, 50)? / 100;
            (Some(enterprise), sub(add(enterprise, cash)?, debt)?)
        },
        _ => return Err("Choose equity estimate or revenue multiple".into()),
    };
    let target = amount(&plan.target_raise)?;
    let committed = amount(&plan.committed_raise)?;
    let fees = amount(&plan.raise_fees)?;
    if committed > target { return Err("Indicated commitments cannot exceed the target".into()); }
    if fees > target { return Err("Raise fees cannot exceed the target".into()); }
    let closing_month = if target > 0 {
        if equity <= 0 { return Err("A priced equity round needs a positive pre-money equity value".into()); }
        let close = month_index(&plan.close_month)?;
        if close < start || close >= start + plan.months.len() as i32 { return Err("Funding close month must be inside the forecast".into()); }
        Some(close)
    } else { None };
    let post = add(equity, target)?;
    let investor_bps = if target == 0 { 0 } else { add(mul(target, 10000)?, post / 2)? / post };
    let net_proceeds = sub(target, fees)?;
    let mut base = cash;
    let mut financed = cash;
    let mut lowest = cash;
    let mut total_operating = 0;
    let mut first_shortfall = None;
    let mut first_shortfall_with_raise = None;
    let mut projections = Vec::new();
    for (index, row) in plan.months.iter().enumerate() {
        if month_index(&row.month)? != start + index as i32 { return Err("Forecast months must be consecutive and start at the plan start month".into()); }
        let receipts = amount(&row.receipts)?;
        let payments = amount(&row.payments)?;
        let net = sub(receipts, payments)?;
        total_operating = add(total_operating, net)?;
        let other_funding = amount(&row.other_funding)?;
        base = add(add(base, net)?, other_funding)?;
        let funding = if closing_month == Some(start + index as i32) { net_proceeds } else { 0 };
        financed = add(add(add(financed, net)?, other_funding)?, funding)?;
        lowest = lowest.min(base);
        if base < 0 && first_shortfall.is_none() { first_shortfall = Some(row.month.clone()); }
        if financed < 0 && first_shortfall_with_raise.is_none() { first_shortfall_with_raise = Some(row.month.clone()); }
        projections.push(Projection { month: row.month.clone(), receipts: decimal(receipts), payments: decimal(payments), operating_net: decimal(net), other_funding: decimal(other_funding), closing_cash: decimal(base), financing: decimal(funding), closing_cash_with_raise: decimal(financed) });
    }
    Ok(Model {
        currency: plan.currency.clone(), opening_cash: decimal(cash), enterprise_value: enterprise.map(decimal),
        equity_value: decimal(equity), post_money: decimal(post), funding_gap: decimal(sub(target, committed)?),
        net_proceeds: decimal(net_proceeds), new_investor_percent: decimal(investor_bps), existing_holder_percent: decimal(10000 - investor_bps),
        first_shortfall, first_shortfall_with_raise, lowest_cash: decimal(lowest), closing_cash: decimal(base),
        average_monthly_operating_net: decimal(total_operating / plan.months.len() as i128), projections,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    pub fn sample() -> Plan {
        Plan { label: "Base".into(), currency: "AUD".into(), tax_basis: "inclusive".into(), start_month: "2026-12".into(), reference: "Test assumptions".into(), opening_cash: "100000".into(), valuation_method: "equity_estimate".into(), equity_estimate: "4000000".into(), annual_revenue: "0".into(), revenue_multiple: "0".into(), debt: "0".into(), target_raise: "1000000".into(), committed_raise: "250000".into(), raise_fees: "50000".into(), close_month: "2027-01".into(), months: vec![Month { month: "2026-12".into(), receipts: "10000".into(), payments: "70000".into(), other_funding: "0".into() }, Month { month: "2027-01".into(), receipts: "20000".into(), payments: "70000".into(), other_funding: "0".into() }] }
    }
    #[test] fn exact_cents() { assert_eq!(amount("0.10").unwrap() + amount("0.20").unwrap(), 30); assert_eq!(decimal(-1), "-0.01"); }
    #[test] fn invalid_amounts() { for v in ["", " 1", "1 ", "1e3", "-1", "+1", ".5", "1.", "1.001", "1,000", "NaN", "1.2.3"] { assert!(amount(v).is_err(), "{v}"); } }
    #[test] fn cents_padding() { assert_eq!(amount("1.2").unwrap(), 120); assert_eq!(amount("0001.02").unwrap(), 102); }
    #[test] fn priced_round() { let m = calculate(&sample()).unwrap(); assert_eq!(m.post_money, "5000000.00"); assert_eq!(m.new_investor_percent, "20.00"); assert_eq!(m.existing_holder_percent, "80.00"); assert_eq!(m.funding_gap, "750000.00"); }
    #[test] fn timing_and_fees() { let m = calculate(&sample()).unwrap(); assert_eq!(m.projections[0].closing_cash_with_raise, "40000.00"); assert_eq!(m.projections[1].financing, "950000.00"); assert_eq!(m.projections[1].closing_cash_with_raise, "940000.00"); assert_eq!(m.first_shortfall.as_deref(), Some("2027-01")); assert!(m.first_shortfall_with_raise.is_none()); }
    #[test] fn no_assumed_raise() { let m = calculate(&sample()).unwrap(); assert_eq!(m.closing_cash, "-10000.00"); assert_eq!(m.lowest_cash, "-10000.00"); assert_eq!(m.average_monthly_operating_net, "-55000.00"); }
    #[test] fn revenue_multiple_bridge() { let mut p = sample(); p.valuation_method = "revenue_multiple".into(); p.annual_revenue = "1000000".into(); p.revenue_multiple = "3.50".into(); p.debt = "200000".into(); let m = calculate(&p).unwrap(); assert_eq!(m.enterprise_value.as_deref(), Some("3500000.00")); assert_eq!(m.equity_value, "3400000.00"); }
    #[test] fn half_cent_rounding() { let mut p = sample(); p.valuation_method = "revenue_multiple".into(); p.annual_revenue = "0.01".into(); p.revenue_multiple = "0.50".into(); let m = calculate(&p).unwrap(); assert_eq!(m.enterprise_value.as_deref(), Some("0.01")); }
    #[test] fn non_positive_priced_round_rejected() { let mut p = sample(); p.equity_estimate = "0".into(); assert!(calculate(&p).is_err()); }
    #[test] fn no_round() { let mut p=sample();p.target_raise="0".into();p.committed_raise="0".into();p.raise_fees="0".into();p.close_month="".into();let m=calculate(&p).unwrap();assert_eq!(m.new_investor_percent,"0.00");assert_eq!(m.existing_holder_percent,"100.00"); }
    #[test] fn fees_cannot_exceed_raise() { let mut p=sample();p.raise_fees="1000001".into();assert!(calculate(&p).is_err()); }
    #[test] fn commitments_cannot_exceed_target() { let mut p=sample();p.committed_raise="1000001".into();assert!(calculate(&p).is_err()); }
    #[test] fn close_must_be_in_forecast() { let mut p=sample();p.close_month="2027-03".into();assert!(calculate(&p).is_err()); }
    #[test] fn months_must_be_consecutive() { let mut p=sample();p.months[1].month="2027-02".into();assert!(calculate(&p).is_err()); }
    #[test] fn first_month_must_match() { let mut p=sample();p.start_month="2026-11".into();assert!(calculate(&p).is_err()); }
    #[test] fn invalid_months() { for v in ["2026-13","2026-00","xx26-01","26-01","2026-1","0000-01"] { assert!(month_index(v).is_err()); } }
    #[test] fn no_empty_forecast() { let mut p=sample();p.months.clear();assert!(calculate(&p).is_err()); }
    #[test] fn unsupported_currency() { let mut p=sample();p.currency="JPY".into();assert!(calculate(&p).is_err()); }
    #[test] fn source_required() { let mut p=sample();p.reference=" ".into();assert!(calculate(&p).is_err()); }
    #[test] fn no_false_shortfall_at_zero() { let mut p=sample();p.opening_cash="60000".into();p.months.truncate(1);p.close_month="2026-12".into();assert!(calculate(&p).unwrap().first_shortfall.is_none()); }
    #[test] fn negative_equity_without_raise() { let mut p=sample();p.valuation_method="revenue_multiple".into();p.debt="200000".into();p.target_raise="0".into();p.committed_raise="0".into();p.raise_fees="0".into();assert_eq!(calculate(&p).unwrap().equity_value,"-100000.00"); }
    #[test] fn overflow_is_error() { assert!(mul(i128::MAX,2).is_err());assert!(add(i128::MAX,1).is_err()); }
    #[test] fn non_equity_funding_is_cash_not_dilution() { let mut p=sample();p.months[0].other_funding="40000".into();let m=calculate(&p).unwrap();assert_eq!(m.projections[0].closing_cash,"80000.00");assert_eq!(m.closing_cash,"30000.00");assert_eq!(m.projections[1].closing_cash_with_raise,"980000.00");assert_eq!(m.new_investor_percent,"20.00");assert_eq!(m.average_monthly_operating_net,"-55000.00"); }
    #[test] fn unknown_tax_basis_is_not_invented_for_legacy_data() { let mut v=serde_json::to_value(sample()).unwrap();v.as_object_mut().unwrap().remove("tax_basis");for row in v["months"].as_array_mut().unwrap(){row.as_object_mut().unwrap().remove("other_funding");}let p:Plan=serde_json::from_value(v).unwrap();assert_eq!(p.tax_basis,"not_recorded");assert_eq!(p.months[0].other_funding,"0");assert!(calculate(&p).is_ok()); }
    #[test] fn invalid_tax_basis_rejected() { let mut p=sample();p.tax_basis="assume-GST".into();assert!(calculate(&p).is_err()); }
    #[test] fn unknown_fields_rejected() { let mut v=serde_json::to_value(sample()).unwrap();v["company_id"]=serde_json::json!("other");assert!(serde_json::from_value::<Plan>(v).is_err()); }
}
