// Wire types only. Financial calculations, validation and persistence live in finance-engine/.
export interface ForecastMonth { month: string; receipts: string; payments: string }
export interface FinancePlan {
  label: string; currency: string; start_month: string; reference: string;
  opening_cash: string; valuation_method: string; equity_estimate: string;
  annual_revenue: string; revenue_multiple: string; debt: string;
  target_raise: string; committed_raise: string; raise_fees: string; close_month: string;
  months: ForecastMonth[];
}
export interface FinanceModel {
  currency: string; opening_cash: string; enterprise_value: string | null; equity_value: string;
  post_money: string; funding_gap: string; net_proceeds: string;
  new_investor_percent: string; existing_holder_percent: string;
  first_shortfall: string | null; first_shortfall_with_raise: string | null;
  lowest_cash: string; closing_cash: string; average_monthly_operating_net: string;
  projections: { month: string; receipts: string; payments: string; operating_net: string; closing_cash: string; financing: string; closing_cash_with_raise: string }[];
}
export interface FinanceReply {
  document: { revision: number; actor_id: string; saved_at: string; plan: FinancePlan } | null;
  model: FinanceModel | null;
  history: { revision: number; label: string; equity_value: string; currency: string; saved_at: string; reference: string }[];
}
