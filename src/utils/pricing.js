import { PLAN_CONFIG } from "../config/plans.js";
export { resolveTier, validateCustomQuantities } from "../../supabase/functions/_shared/subscriptionPlans.js";

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatINR(amount) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError("Amount must be a non-negative whole number.");
  return currencyFormatter.format(amount).replace(/\u00a0/g, "");
}

export function calculateTotal(annualPriceINR, years) {
  if (!Number.isSafeInteger(annualPriceINR) || annualPriceINR < 0) throw new RangeError("Annual price must be a non-negative whole number.");
  if (!Number.isInteger(years) || years < PLAN_CONFIG.minYears || years > PLAN_CONFIG.maxYears) {
    throw new RangeError(`Years must be between ${PLAN_CONFIG.minYears} and ${PLAN_CONFIG.maxYears}.`);
  }
  const total = annualPriceINR * years;
  if (!Number.isSafeInteger(total)) throw new RangeError("Subscription total is too large.");
  return total;
}

export function createCheckoutSummary(plan, years) {
  if (!plan || !Number.isSafeInteger(plan.annualPriceINR) || plan.annualPriceINR < 0) {
    throw new TypeError("A priced plan is required for checkout.");
  }
  return Object.freeze({
    planId: plan.id,
    planName: plan.name,
    years,
    annualPriceINR: plan.annualPriceINR,
    totalINR: calculateTotal(plan.annualPriceINR, years),
  });
}
