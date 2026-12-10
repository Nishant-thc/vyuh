/**
 * Composable 5-Condition Text Filter Engine (PRD §4.3)
 * Supports: contains, excludes, exact, starts_with, ends_with, regex, not_regex
 */

export type FilterOperator =
  | "contains"
  | "excludes"
  | "exact"
  | "starts_with"
  | "ends_with"
  | "regex"
  | "not_regex";

export interface TextFilterCondition {
  id: string;
  operator: FilterOperator;
  value: string;
}

export const MAX_COMPOSABLE_CONDITIONS = 5;

export function matchesCondition(
  target: string,
  condition: TextFilterCondition
): boolean {
  const val = condition.value.trim();
  if (!val) return true;
  const hay = target.toLowerCase();
  const needle = val.toLowerCase();

  switch (condition.operator) {
    case "contains":
      return hay.includes(needle);
    case "excludes":
      return !hay.includes(needle);
    case "exact":
      return hay === needle;
    case "starts_with":
      return hay.startsWith(needle);
    case "ends_with":
      return hay.endsWith(needle);
    case "regex":
      try {
        return new RegExp(val, "i").test(target);
      } catch {
        return false;
      }
    case "not_regex":
      try {
        return !new RegExp(val, "i").test(target);
      } catch {
        return true;
      }
    default:
      return true;
  }
}

export function applyComposableTextFilters<T>(
  items: T[],
  getText: (item: T) => string,
  conditions: TextFilterCondition[],
  combinator: "AND" | "OR" = "AND"
): T[] {
  const active = conditions
    .slice(0, MAX_COMPOSABLE_CONDITIONS)
    .filter((c) => c.value.trim().length > 0);
  if (active.length === 0) return items;

  return items.filter((item) => {
    const text = getText(item);
    return combinator === "AND"
      ? active.every((c) => matchesCondition(text, c))
      : active.some((c) => matchesCondition(text, c));
  });
}
