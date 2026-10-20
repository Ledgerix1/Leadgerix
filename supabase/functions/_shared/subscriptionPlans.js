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

export const ACCOUNT_CATEGORIES = Object.freeze(["managers", "users", "viewers"]);

export function validateCustomQuantities(quantities) {
  const errors = {};
  for (const key of [...ACCOUNT_CATEGORIES, "listings"]) {
    const value = quantities?.[key];
    if (!Number.isSafeInteger(value) || value < 0) errors[key] = `${key} must be a whole number of zero or more.`;
  }
  return errors;
}

export function resolveTier(quantities) {
  if (Object.keys(validateCustomQuantities(quantities)).length) return null;
  return PLAN_CONFIG.tiers.find((tier) =>
    quantities.managers <= tier.managers &&
    quantities.users <= tier.users &&
    quantities.viewers <= tier.viewers &&
    quantities.listings <= tier.listings
  ) ?? null;
}

export function resolveEffectivePlan(planId, customEntitlements) {
  if (planId === "custom") {
    const tier = resolveTier(customEntitlements);
    return tier ? { id: "custom", name: "Custom", ...customEntitlements } : null;
  }
  return PLAN_CONFIG.tiers.find((tier) => tier.id === planId) ?? null;
}

export function accountCategoryForRole(role) {
  if (role === "MANAGER" || role === "ADMIN") return "managers";
  if (role === "USER") return "users";
  if (role === "VIEWER") return "viewers";
  return null;
}

export function assessSubscriptionCapacity({ planId, customEntitlements, subscriptionStatus, usage, role }) {
  const plan = resolveEffectivePlan(planId, customEntitlements);
  if (!plan) {
    return { allowed: false, code: "SUBSCRIPTION_NOT_CONFIGURED", message: "This organisation has no valid account plan. Contact Leadgerix to review its subscription." };
  }
  if (!["ACTIVE", "TRIAL"].includes(subscriptionStatus)) {
    return {
      allowed: false,
      code: "SUBSCRIPTION_INACTIVE",
      planId: plan.id,
      subscriptionStatus,
      message: `Account creation is unavailable while the ${plan.name} subscription is ${String(subscriptionStatus || "inactive").toLowerCase()}. Contact Leadgerix for help.`,
    };
  }

  const overLimitCategory = ACCOUNT_CATEGORIES.find((category) => Number(usage?.[category] ?? 0) > plan[category]);
  const category = accountCategoryForRole(role);
  if (!category) return { allowed: false, code: "INVALID_ACCOUNT_ROLE", message: "Choose a valid organisation account role." };
  const current = Number(usage?.[category] ?? 0);
  const limit = plan[category];
  if (overLimitCategory) {
    const overLimit = Number(usage?.[overLimitCategory] ?? 0);
    return {
      allowed: false,
      code: "SUBSCRIPTION_OVER_LIMIT",
      planId: plan.id,
      category: overLimitCategory,
      limit: plan[overLimitCategory],
      current: overLimit,
      remaining: 0,
      message: `Current ${overLimitCategory} usage (${overLimit}) exceeds the ${plan.name} limit (${plan[overLimitCategory]}). Reduce active account usage or contact Leadgerix to change the plan before creating accounts.`,
    };
  }
  if (current >= limit) {
    const categoryLabel = category === "managers" ? "manager" : category === "users" ? "employee user" : "viewer";
    const message = limit === 0
      ? `${categoryLabel[0].toUpperCase()}${categoryLabel.slice(1)} accounts are not included in the ${plan.name} plan. Contact Leadgerix to discuss an upgrade.`
      : `Your ${plan.name} subscription allows a maximum of ${limit} ${categoryLabel} accounts, and all ${current} seats are currently in use. Contact Leadgerix to upgrade the subscription.`;
    return {
      allowed: false,
      code: "SUBSCRIPTION_LIMIT_REACHED",
      planId: plan.id,
      category,
      limit,
      current,
      remaining: 0,
      message,
    };
  }
  return { allowed: true, planId: plan.id, category, limit, current, remaining: limit - current - 1 };
}

export function accountUsageIsWithinPlan(planId, usage, customEntitlements) {
  const plan = resolveEffectivePlan(planId, customEntitlements);
  return Boolean(plan && ACCOUNT_CATEGORIES.every((category) => Number(usage?.[category] ?? 0) <= plan[category]));
}

export function assessProspectiveUsage({ planId, customEntitlements, subscriptionStatus, usage }) {
  const plan = resolveEffectivePlan(planId, customEntitlements);
  if (!plan) return { allowed: false, code: "SUBSCRIPTION_NOT_CONFIGURED", message: "This organisation has no valid account plan. Contact Leadgerix to review its subscription." };
  if (!["ACTIVE", "TRIAL"].includes(subscriptionStatus)) {
    return {
      allowed: false,
      code: "SUBSCRIPTION_INACTIVE",
      planId: plan.id,
      subscriptionStatus,
      message: `Account changes are unavailable while the ${plan.name} subscription is ${String(subscriptionStatus || "inactive").toLowerCase()}. Contact Leadgerix for help.`,
    };
  }
  const category = ACCOUNT_CATEGORIES.find((key) => Number(usage?.[key] ?? 0) > plan[key]);
  if (category) {
    const current = Number(usage?.[category] ?? 0);
    const label = category === "managers" ? "manager" : category === "users" ? "employee user" : "viewer";
    return {
      allowed: false,
      code: "SUBSCRIPTION_OVER_LIMIT",
      planId: plan.id,
      category,
      limit: plan[category],
      current,
      remaining: 0,
      message: `This change would leave ${current} active ${label} accounts against the ${plan.name} limit of ${plan[category]}. Reduce active account usage or contact Leadgerix to change the plan.`,
    };
  }
  return { allowed: true, planId: plan.id };
}

export function subscriptionUsageSummary({ planId, customEntitlements, subscriptionStatus, usage }) {
  const plan = resolveEffectivePlan(planId, customEntitlements);
  if (!plan) return { plan: null, withinLimits: false, overLimitCategories: [] };
  const overLimitCategories = ACCOUNT_CATEGORIES.filter((category) => Number(usage?.[category] ?? 0) > plan[category]);
  return {
    plan,
    withinLimits: overLimitCategories.length === 0,
    overLimitCategories,
    subscriptionStatus,
    categories: Object.fromEntries(ACCOUNT_CATEGORIES.map((category) => [category, {
      used: Number(usage?.[category] ?? 0),
      limit: plan[category],
      remaining: Math.max(0, plan[category] - Number(usage?.[category] ?? 0)),
      overLimit: Number(usage?.[category] ?? 0) > plan[category],
    }])),
  };
}
