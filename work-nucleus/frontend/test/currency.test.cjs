const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { formatCompactMoney, formatMoney, formatTotals, rewardTotals, totalsByCurrency } =
  load("lib/currency.ts");

describe("formatMoney", () => {
  test("shows each amount in its own currency", () => {
    assert.equal(formatMoney(170765, "INR"), "₹1,70,765");
    assert.equal(formatMoney("2500", "USD"), "$2,500");
    assert.equal(formatMoney(2500, " usd "), "$2,500");
    assert.equal(formatCompactMoney(170000, "INR"), "₹1.7L");
    assert.equal(formatCompactMoney(2500, "USD"), "$2.5K");
  });

  test("counts a missing currency as rupees, and never fails on an unknown one", () => {
    assert.equal(formatMoney(500), "₹500");
    assert.equal(formatMoney(null, null), "₹0");
    assert.equal(formatMoney(2500, "not-a-code"), "NOT-A-CODE 2,500");
    assert.equal(formatCompactMoney(2500, "not-a-code"), "NOT-A-CODE 2,500");
  });
});

describe("totals", () => {
  const rewards = [
    { status: "PAID", rewardAmount: "900", currency: "USD" },
    { status: "PAID", rewardAmount: 50000, currency: "INR" },
    { status: "APPROVED", rewardAmount: 20000 },
    { status: "POTENTIAL", rewardAmount: 99999, currency: "INR" },
  ];

  test("never add two currencies together", () => {
    const earned = rewardTotals(rewards, "PAID", "APPROVED");
    assert.deepEqual(earned, [
      { currency: "INR", amount: 70000 },
      { currency: "USD", amount: 900 },
    ]);
    assert.equal(formatTotals(earned), "₹70,000 + $900");
    assert.equal(formatTotals(earned, formatCompactMoney), "₹70K + $900");
  });

  test("are zero rupees when there is nothing", () => {
    assert.equal(formatTotals(rewardTotals(undefined, "PAID")), "₹0");
    assert.equal(formatTotals(totalsByCurrency([{ amount: 0, currency: "USD" }])), "₹0");
  });
});
