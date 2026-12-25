// The rows of the cash statement (finance's 13-week workbook) and which one a line belongs to. The forecast uses all of them; the payables filter uses them as categories, because units write some thirty of their own.
import { isOwn, isTotalLoan, lcStage, lcEarly, TOTAL_LOAN } from "./cashgroups.js";
import { kindOf } from "./cashregular.js";
export const ROWS = [["in", "inv", "Invoiced customers"], ["in", "maint", "Maintenance and advance collection"], ["in", "stock", "LC sales, in stock or at customs"], ["in", "lc", "LC sales, goods not here yet"], ["in", "own", "Sister companies and related parties"], ["in", "xin", "In the bank, not listed"],
  ["out", "sal", "Salaries and wages"], ["out", "tax", "Pension and income tax"], ["out", "vat", "Other taxes"], ["out", "cust", "Customs"], ["out", "loan", "Bank loans"], ["out", "lcp", "LC and import payments"], ["out", "supp", "Suppliers and purchases"], ["out", "rent", "Rent and lease"], ["out", "veh", "Vehicles, fuel and transport"], ["out", "util", "Utilities, insurance and services"], ["out", "capex", "Capital, design and construction"], ["out", "sav", "Staff savings"], ["out", "other", "Other payments"], ["out", "xout", "From the bank, not listed"]];
const OUT = [[/^allowance/, "sal"], [/tax|^vat|^wht|withh|^profit/, "vat"], [/custom|djibouti/, "cust"], [/loan/, "loan"], [/^lc\b|import obligation/, "lcp"], [/insurance|insu\b|electric|utilit|security|medical|printing|consult|operating|social|board fee|telecom/, "util"],
  [/car rent|rental c\b|vehicle|fuel|transp|oil filter/, "veh"], [/rent|lease/, "rent"], [/construction|factory|^erp|design|capex/, "capex"], [/saving|c sav/, "sav"], [/purchase|supplier|^hw$|maint|hard ware/, "supp"]];
export function rowOf(it) {
  if (it.row) return it.row;
  const n = String(it.typeCode || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (it.kind === "in") return isOwn(it) ? "own" : lcEarly(it) ? "lc" : lcStage(it) || n === "stock" ? "stock" : /maint|advance/.test(n) ? "maint" : "inv";
  if (kindOf(it.typeCode)) return kindOf(it.typeCode); if (/income|pension/i.test(it.description || "") && /tax/.test(n)) return "tax";
  for (const [re, k] of OUT) if (re.test(n)) return k; return /loan/i.test(it.party || "") ? "loan" : "other";
}
export const payCat = (it) => (isTotalLoan(it) ? TOTAL_LOAN : (ROWS.find((r) => r[1] === rowOf(it)) || [])[2] || "Other payments");
