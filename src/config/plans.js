export const PLAN_CONFIG = Object.freeze({
  minYears: 1,
  maxYears: 10,
  tiers: Object.freeze([
    Object.freeze({ id: "silver", name: "Silver", managers: 5, users: 20, viewers: 0, listings: 5000, annualPriceINR: 24999 }),
    Object.freeze({ id: "gold", name: "Gold", managers: 15, users: 50, viewers: 1800, listings: 20000, annualPriceINR: 49999 }),
    Object.freeze({ id: "platinum", name: "Platinum", managers: 100, users: 500, viewers: 5000, listings: 100000, annualPriceINR: 89999 }),
  ]),
});

export const SUBSCRIPTION_PLANS = Object.freeze([
  ...PLAN_CONFIG.tiers,
  Object.freeze({ id: "custom", name: "Custom", custom: true }),
]);
