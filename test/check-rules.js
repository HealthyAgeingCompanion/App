// Quick checks of the report rules against the faults found on 18 December.
// Run: node test/check-rules.js
const assert = require("assert");
const { statProblem, quotedFrom, repeatedWords } = require("../report.js");
const person = ["I sleep about 6 hours and you know I snack a lot", "Memory is fine. Not much exercise."];
const cases = [
  ["6 hours", "and you snack a lot and have wine most nights", "a figure the person gave"],
  ["10 minutes", "on the other three S's", "recommended amount"],
  ["150 minutes", "of moderate activity a week", "recommended amount"],
  ["21%", "fewer falls among people who exercise", null],
  ["1 in 3", "lower risk of dementia", null],
  ["30%", "of people your age", "no research result"],
];
for (const [value, label, expect] of cases) {
  const p = statProblem(value, label, "Some reason text.", person);
  if (expect === null) assert.strictEqual(p, null, `${value} ${label} should be allowed, got: ${p}`);
  else assert.ok(p, `${value} ${label} should be rejected`);
  console.log(`${p ? "rejected" : "allowed "}  ${value} ${label}${p ? "  (" + p + ")" : ""}`);
}
assert.ok(quotedFrom("Memory's fine", person), "near-quote of Memory is fine");
assert.ok(!quotedFrom("I do weights at home", person), "invented quote must fail");
assert.ok(!quotedFrom("I sleep about 8 hours", person), "wrong number must fail");
console.log("quotes: near-quote accepted, invented and wrong-number quotes rejected");
assert.deepStrictEqual(repeatedWords("Today: plan one planned snack plate."), ["plan…planned"]);
console.log("repeated words: 'plan one planned' caught");
console.log("ALL RULE CHECKS PASSED");
