import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAN_CONFIG } from "../src/config/plans.js";
import { calculateTotal, createCheckoutSummary, formatINR, resolveTier, validateCustomQuantities } from "../src/utils/pricing.js";
import {
  accountUsageIsWithinPlan,
  assessProspectiveUsage,
  assessSubscriptionCapacity,
  subscriptionUsageSummary,
} from "../supabase/functions/_shared/subscriptionPlans.js";

test("plan limits and prices match the published configuration", () => {
  assert.deepEqual(PLAN_CONFIG.tiers.map(({ id, managers, users, viewers, listings, annualPriceINR }) => ({ id, managers, users, viewers, listings, annualPriceINR })), [
    { id: "silver", managers: 5, users: 20, viewers: 0, listings: 5000, annualPriceINR: 24999 },
    { id: "gold", managers: 15, users: 50, viewers: 1800, listings: 20000, annualPriceINR: 49999 },
    { id: "platinum", managers: 100, users: 500, viewers: 5000, listings: 100000, annualPriceINR: 89999 },
  ]);
});

test("year selector and totals respect configured bounds", () => {
  assert.equal(PLAN_CONFIG.minYears, 1);
  assert.equal(PLAN_CONFIG.maxYears, 10);
  assert.equal(calculateTotal(24999, 1), 24999);
  assert.equal(calculateTotal(24999, 10), 249990);
  assert.throws(() => calculateTotal(24999, 0), RangeError);
  assert.throws(() => calculateTotal(24999, 11), RangeError);
});

test("Indian currency formatting groups thousands", () => {
  assert.equal(formatINR(24999), "₹24,999");
  assert.equal(formatINR(49999), "₹49,999");
  assert.equal(formatINR(89999), "₹89,999");
  assert.equal(formatINR(100000), "₹1,00,000");
  assert.throws(() => formatINR(-1), RangeError);
});

test("tier resolution chooses the cheapest tier satisfying every limit", () => {
  assert.equal(resolveTier({ managers: 3, users: 10, viewers: 0, listings: 1000 }).id, "silver");
  assert.equal(resolveTier({ managers: 5, users: 20, viewers: 0, listings: 5000 }).id, "silver");
  assert.equal(resolveTier({ managers: 6, users: 20, viewers: 0, listings: 5000 }).id, "gold");
  assert.equal(resolveTier({ managers: 15, users: 50, viewers: 1800, listings: 20000 }).id, "gold");
  assert.equal(resolveTier({ managers: 16, users: 50, viewers: 1800, listings: 20000 }).id, "platinum");
  assert.equal(resolveTier({ managers: 100, users: 500, viewers: 5000, listings: 100000 }).id, "platinum");
  assert.equal(resolveTier({ managers: 101, users: 0, viewers: 0, listings: 0 }), null);
  assert.equal(resolveTier({ managers: 0, users: 0, viewers: 5001, listings: 0 }), null);
  assert.equal(resolveTier({ managers: 0, users: 0, viewers: 0, listings: 100001 }), null);
});

test("each account and listing boundary advances to the next qualifying tier", () => {
  const dimensions = ["managers", "users", "viewers", "listings"];
  for (const dimension of dimensions) {
    const silver = { managers: 0, users: 0, viewers: 0, listings: 0 };
    silver[dimension] = PLAN_CONFIG.tiers[0][dimension];
    assert.equal(resolveTier(silver).id, "silver", `Silver boundary for ${dimension}`);
    silver[dimension] += 1;
    assert.equal(resolveTier(silver).id, "gold", `Silver overflow for ${dimension}`);

    const gold = { managers: 0, users: 0, viewers: 0, listings: 0 };
    gold[dimension] = PLAN_CONFIG.tiers[1][dimension];
    assert.equal(resolveTier(gold).id, "gold", `Gold boundary for ${dimension}`);
    gold[dimension] += 1;
    assert.equal(resolveTier(gold).id, "platinum", `Gold overflow for ${dimension}`);

    const platinum = { managers: 0, users: 0, viewers: 0, listings: 0 };
    platinum[dimension] = PLAN_CONFIG.tiers[2][dimension] + 1;
    assert.equal(resolveTier(platinum), null, `Platinum overflow for ${dimension}`);
  }
});

test("invalid custom quantities are rejected", () => {
  assert.deepEqual(validateCustomQuantities({ managers: 0, users: 0, viewers: 0, listings: 0 }), {});
  const errors = validateCustomQuantities({ managers: -1, users: 2.5, viewers: "4", listings: Number.MAX_SAFE_INTEGER + 1 });
  assert.deepEqual(Object.keys(errors), ["managers", "users", "viewers", "listings"]);
  assert.equal(resolveTier({ managers: -1, users: 0, viewers: 0, listings: 0 }), null);
});

test("checkout placeholder summary is accurate and rejects unpriced plans", () => {
  const summary = createCheckoutSummary(PLAN_CONFIG.tiers[1], 3);
  assert.deepEqual(summary, { planId: "gold", planName: "Gold", years: 3, annualPriceINR: 49999, totalINR: 149997 });
  assert.throws(() => createCheckoutSummary({ id: "enterprise", name: "Enterprise" }, 1), TypeError);
});

test("account capacity counts the primary manager and enforces active plan seats", () => {
  const plan = { planId: "silver", subscriptionStatus: "ACTIVE", usage: { managers: 4, users: 20, viewers: 0 } };
  assert.deepEqual(assessSubscriptionCapacity({ ...plan, role: "MANAGER" }), {
    allowed: true, planId: "silver", category: "managers", limit: 5, current: 4, remaining: 0,
  });
  const managerLimit = assessSubscriptionCapacity({ ...plan, usage: { ...plan.usage, managers: 5 }, role: "MANAGER" });
  assert.equal(managerLimit.code, "SUBSCRIPTION_LIMIT_REACHED");
  assert.deepEqual([managerLimit.category, managerLimit.limit, managerLimit.current, managerLimit.remaining], ["managers", 5, 5, 0]);
  const viewerLimit = assessSubscriptionCapacity({ ...plan, role: "VIEWER" });
  assert.equal(viewerLimit.code, "SUBSCRIPTION_LIMIT_REACHED");
  assert.equal(viewerLimit.limit, 0);
  assert.equal(assessSubscriptionCapacity({ ...plan, subscriptionStatus: "EXPIRED", role: "USER" }).code, "SUBSCRIPTION_INACTIVE");
});

test("prospective account changes honor custom limits without deleting over-limit accounts", () => {
  const entitlements = { managers: 6, users: 22, viewers: 2, listings: 6000 };
  const usage = { managers: 6, users: 22, viewers: 2 };
  assert.equal(accountUsageIsWithinPlan("custom", usage, entitlements), true);
  assert.equal(assessProspectiveUsage({ planId: "custom", customEntitlements: entitlements, subscriptionStatus: "ACTIVE", usage }).allowed, true);
  const overLimit = { ...usage, users: 23 };
  assert.equal(accountUsageIsWithinPlan("custom", overLimit, entitlements), false);
  assert.equal(assessProspectiveUsage({ planId: "custom", customEntitlements: entitlements, subscriptionStatus: "ACTIVE", usage: overLimit }).code, "SUBSCRIPTION_OVER_LIMIT");
  const downgraded = subscriptionUsageSummary({ planId: "silver", subscriptionStatus: "ACTIVE", usage: { managers: 6, users: 22, viewers: 2 } });
  assert.equal(downgraded.withinLimits, false);
  assert.deepEqual(downgraded.overLimitCategories, ["managers", "users", "viewers"]);
});
