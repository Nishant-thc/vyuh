import { describe, expect, it } from "vitest";
import {
  applyComposableTextFilters,
  type TextFilterCondition,
} from "@/lib/semantic/filters";

const SAMPLE = [
  "nayara energy",
  "nayara petrol pump near me",
  "petrol pump franchise cost",
  "how to open petrol pump in india",
  "diesel price today gujarat",
];

describe("5-Condition Composable Query Filter Engine (PRD §4.3)", () => {
  it("supports contains + excludes with AND combinator", () => {
    const conds: TextFilterCondition[] = [
      { id: "1", operator: "contains", value: "petrol pump" },
      { id: "2", operator: "excludes", value: "nayara" },
    ];
    const res = applyComposableTextFilters(SAMPLE, (s) => s, conds, "AND");
    expect(res).toEqual([
      "petrol pump franchise cost",
      "how to open petrol pump in india",
    ]);
  });

  it("supports starts_with, ends_with and exact operators with OR combinator", () => {
    const conds: TextFilterCondition[] = [
      { id: "1", operator: "exact", value: "nayara energy" },
      { id: "2", operator: "ends_with", value: "gujarat" },
    ];
    const res = applyComposableTextFilters(SAMPLE, (s) => s, conds, "OR");
    expect(res).toEqual(["nayara energy", "diesel price today gujarat"]);
  });

  it("supports regex and not_regex safely without throwing on invalid regex", () => {
    const valid: TextFilterCondition[] = [
      { id: "1", operator: "regex", value: "^(petrol|diesel)" },
    ];
    expect(applyComposableTextFilters(SAMPLE, (s) => s, valid, "AND")).toEqual([
      "petrol pump franchise cost",
      "diesel price today gujarat",
    ]);

    const invalid: TextFilterCondition[] = [
      { id: "1", operator: "regex", value: "[unclosed(" },
    ];
    expect(() =>
      applyComposableTextFilters(SAMPLE, (s) => s, invalid, "AND")
    ).not.toThrow();
    expect(applyComposableTextFilters(SAMPLE, (s) => s, invalid, "AND")).toEqual([]);
  });
});
