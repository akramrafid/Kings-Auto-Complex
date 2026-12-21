import {
  currentMonthToDateRange,
  endOfMonth,
  formatDateDisplay,
  isValidIsoDate,
  lastFullMonthRange,
  parseIsoParts,
  toIsoDate,
} from "@/lib/dates";

/**
 * Deterministic NLU Utilities (Zero-AI):
 * - Text normalization + English/Banglish contraction & noise cleanup
 * - Ordered multi-word phrase canonicalization (most specific first)
 * - Comprehensive English + Banglish synonym dictionary
 * - Damerau-Levenshtein fuzzy typo correction
 * - Date & range extraction (today, yesterday, last 7 days, this/last month, Jan-Dec, ISO dates)
 */

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "am",
  "to", "of", "in", "on", "at", "for", "by", "with", "from", "about",
  "it", "this", "that", "these", "those", "my", "our", "your", "me", "us", "we", "i",
  "do", "does", "did", "can", "could", "would", "should", "will", "please", "pls", "plz", "past",
  "tell", "show", "give", "get", "check", "see", "find", "know", "want", "need", "much", "many",
  "bhai", "bro", "boss", "sir", "ektu", "dekhao", "dekhan", "bolo", "bolen",
  "amar", "amader", "ei", "ta", "ti", "er", "te", "ke", "ki", "kono", "ache", "ase", "hoyeche", "hoise",
]);

/**
 * Multi-word phrase canonicalizations applied BEFORE single-word lookup.
 * Ordered most-specific -> least-specific so narrower intents win cleanly.
 */
const PHRASE_MAP: Array<[RegExp, string]> = [
  // Archived lists BEFORE generic archive/restore how-to
  [/\b(archived staff|inactive staff|archived services?|inactive services?|show archived|list archived|archived list|inactive list)\b/g, " archived_list "],
  [/\b(unpaid without due|unpaid sales? today|unpaid counter)\b/g, " payment_mix "],

  // Reports hub & setup catalog guides
  [/\b(all reports|what reports|available reports|reports hub|report list|list reports|which reports)\b/g, " reports_hub "],
  [/\b(add staff|new staff|create staff|add mechanic|add employee|add service|new service|create service|add car|new car|create car|edit staff|edit service|update service price|change service price)\b/g, " setup_catalog "],

  // Specific edit/delete workflow guides BEFORE generic delete/archive
  [/\b(edit sale|delete sale|delete a sale|delete memo|delete a memo|remove sale|remove memo|cancel memo|cancel a sale|wrong memo|wrong sale|fix memo|undo sale)\b/g, " edit_delete_sale "],
  [/\b(edit expense|edit an expense|delete expense|delete an expense|remove expense|fix expense|wrong expense|update expense)\b/g, " edit_delete_expense "],
  [/\b(edit salary|edit a salary|delete salary|delete a salary|remove salary|double count|double-count|double counting|wrong salary|fix salary)\b/g, " edit_salary "],

  // Stock phrases
  [/\b(out[- ]of[- ]stock|zero[- ]stock|no stock|ran out|run out|stock finished|stock empty|empty stock|stock sesh|stock shesh|stock nai|stock nei|sold out|0 qty|0 quantity|zero qty|out of parts|finished parts)\b/g, " zero_stock "],
  [/\b(low[- ]stock|running low|almost out|almost finished|running out|kom stock|few left|few units|need restock|needs restock|reorder|low inventory|low parts|critical stock)\b/g, " low_stock "],
  [/\b((?:total\s+)?(?:stock|inventory|parts)\s+(?:sale\s+|cost\s+)?(?:value|worth|valuation)|maler dam|worth of inventory)\b/g, " stock_value "],
  [/\b(unlinked|orphan|legacy stock)\b/g, " orphan_stock "],
  [/\b(buy stock|sell stock|stock in|stock out|add stock|deduct stock|stock movement|move stock|restock parts?|add parts?|add item|new item|new part)\b/g, " stock_move "],
  [/\b(negative stock|below zero|cannot sell|can't sell|cant sell|insufficient stock)\b/g, " negative_stock "],

  // Service rate card BEFORE credit card
  [/\b(rate cards?|price cards?|service cards?|price lists?|rate lists?)\b/g, " service "],

  // Workshop documents
  [/\b(job cards?|work orders?|service orders?|workshop orders?|garage orders?|intake sheets?)\b/g, " jobcard "],
  [/\b(sale memos?|cash memos?|counter memos?|sales receipts?)\b/g, " memo "],

  // Payment methods
  [/\b(credit cards?|debit cards?|visa cards?|mastercards?|pos cards?|card payments?)\b/g, " card "],
  [/\b(mobile banking|mfs|payment mix|settlement mix|payment breakdown|settlement breakdown|collection breakdown|payment channels?|payment methods?|payment options?|payment types?|payment status|by payment|cash vs bkash|accepted payment)\b/g, " payment_mix "],

  // Comparisons, annual trends & extremes
  [/\b(compare months?|vs last month|versus last month|compared to last month|compare with last month|month comparison|month over month|mom|better than last month|better or worse than last month|this month vs previous|sales growth|profit growth)\b/g, " compare_month "],
  [/\b(month to month|month-to-month|bi-monthly|bimonthly|12 months?|12-months?|twelve months?|full year|annual|yearly|all months|12 mo|12mo)\b/g, " annual_trend "],
  [/\b(best month|top month|peak month|highest month|highest profit month|most profitable month|shobcheye beshi lav)\b/g, " best_month "],
  [/\b(worst month|lowest month|lowest profit month|weakest month|least profitable month|loss month)\b/g, " worst_month "],

  // Date periods
  [/\b(this month|current month|month to date|mtd|ei mash|eimash|ei mashe|ongoing month|this months)\b/g, " this_month "],
  [/\b(last month|previous month|prev month|past month|goto mash|gotomash|goto mashe|prior month)\b/g, " last_month "],
  [/\b(last 7 days|past 7 days|last seven days|past seven days|seven days|past week|last week|this week|weekly|7 days|7-day|shoptaho|soptaho)\b/g, " last_7_days "],
  [/\b(previous day|day before|a day ago)\b/g, " yesterday "],
  [/\b(this day|current day|so far today|as of today|ajker din)\b/g, " today "],

  // Profit formula BEFORE generic profit
  [/\b(profit formula|how is profit calculated|how do you calculate profit|profit calculation|net profit formula|statement formula|decimal precision|exact calculation|how does reconciliation work|how does statement work|reconciliation formula)\b/g, " profit_formula "],
  [/\b(net profit|net income|bottom line|profit margin|how much did we make|did we make money|make a profit|profit or loss|net earning|net earnings|total profit|lav koto|koto lav|labh koto|koto labh)\b/g, " profit "],

  // Top / aggregate analytics
  [/\b(top services?|best services?|by service|service revenue|popular services?|most sold services?|highest earning services?|best selling services?)\b/g, " top_services "],
  [/\b(most expensive|highest price|costliest|priciest|cheapest|lowest price|least expensive)\b/g, " price_extremes "],
  [/\b(biggest due|highest due|largest due|top debtor|who owes most|who owes the most|most due|max due|most owed|highest balance|biggest balance|largest balance|worst debtor|shobcheye beshi baki)\b/g, " top_dues "],
  [/\b(who owes|owes us|unpaid customers?|customer dues?|customers? who owe|due customers?|due list|baki list|baki ache|koto baki|baki taka|pawna taka|due balance|outstanding balance)\b/g, " dues "],
  [/\b(biggest expenses?|largest expenses?|top expenses?|highest expenses?|most expensive costs?|major expenses?|beshi khoroch)\b/g, " top_expenses "],
  [/\b(average memo|avg memo|average sale|avg sale|average bill|avg bill|ticket size|average ticket|avg ticket|average order|per memo average)\b/g, " avg_memo "],

  // Salary phrases
  [/\b(recent salary|recent salaries|salary history|salary payments?|salary log|salary ledger|last salary|latest salary|latest payroll)\b/g, " salary_recent "],
  [/\b(who is unpaid|who hasnt been paid|who has not been paid|who is left to pay|unpaid staff|unpaid employees?|remaining salary|remaining payroll|pending salary|pending payroll|unpaid payroll|salary remaining|salary due|salary left|salary unpaid|beton baki|kar beton baki)\b/g, " unpaid_salary "],
  [/\b(paid staff|who got paid|who has been paid|fully paid staff|settled staff|salary paid|settled salary|salary settled)\b/g, " paid_salary "],
  [/\b(15th to 14th|15th-14th|15 to 14|payroll cycle|salary cycle|salary period)\b/g, " salary_cycle "],

  // Quantities BEFORE howto (so "how much" / "how many" NEVER trigger howto!)
  [/\b(how much|how many|koto taka|koto|what is|whats|total|mot)\b/g, " total "],

  // Genuine How-To / Process / Capability signals (lookahead preserves target noun!)
  [/\b(how\s+to|how\s+do\s+i|how\s+can\s+i|how\s+should\s+i|how\s+does|how\s+do(?=\s+\w+\s+work)|can\s+i(?=\s+(?:add|create|make|edit|delete|remove|archive|restore|print|pay|collect|use|reset|change|sell|buy|give|apply|record|save|export|switch|run))|kivabe|ki\s+vabe|kemne|kibhabe|steps?\s+to|steps?\s+for|guide\s+to|guide\s+for|walk\s+me\s+through|explain\s+how|where\s+do\s+i|where\s+can\s+i|way\s+to|process\s+to|process\s+for)\b/g, " howto "],

  // Knowledge base topics
  [/\b(keyboard shortcuts?|hotkeys?|short cuts?|key bindings?|quick keys?|alt\s*\+?\s*a|ctrl\s*\+?\s*enter|esc key|escape key|no mouse|keyboard navigation)\b/g, " shortcuts "],
  [/\b(dark mode|night mode|light mode|switch theme|change theme|night shift|color theme|dark theme|light theme)\b/g, " theme "],
  [/\b(forgot password|forgotten password|reset password|lost password|dont remember password|cant login|cannot login|cant sign in|cannot sign in|unable to login|locked out|account locked|password recovery|recover password|who resets password)\b/g, " forgot_password "],
  [/\b(change password|update password|new password|password security|sign out all|logout all|sign out|log out|logout|account settings?|brute force|wrong password|active sessions?|other browsers?)\b/g, " change_password "],
  [/\b(what can you do|who are you|help me|all features|capabilities|commands|examples|what can i ask|what questions|are you ai|do you use ai|without ai|offline chatbot|how do you work)\b/g, " help_overview "],
  [/\b(returning customer|repeat customer|old customer|previous customer|auto fill|autofill|auto match|automatch|01 prefix|why 01|starts? with 01|fill vehicle details|walk-in customer|walk in customer)\b/g, " returning_customer "],
  [/\b(partial payment|part payment|partial due|half paid|installment|collect due|collect dues|receive due|receive dues|collect payment)\b/g, " collect_due "],
  [/\b(print a4|a4 print|letterhead|print report|print statement|print memo|print jobcard|print estimate|save as pdf|export pdf|pdf print)\b/g, " print_a4 "],
  [/\b(archive|deactivate|disable|restore|unarchive|reactivate|cannot delete|cant delete|safe delete|delete staff|delete service)\b/g, " archive_restore "],
  [/\b(offline|no internet|without internet|no wifi|without wifi|shop pc|local database|turso|cloud sync|cloud|vercel|backup|data safety|data retention|1 year|one year|free tier|keep data|store data|retention)\b/g, " offline_cloud "],
  [/\b(global search|command search|quick search|command palette|ctrl\s*\+?\s*k|search box|search bar|jump to|quick jump|how to search|where to search|search everything)\b/g, " global_search "],
  [/\b(legacy url|old django|old url|old app|django|migration|rollback)\b/g, " legacy_django "],
  [/\b(mobile phone|on mobile|on phone|on my phone|mobile view|mobile friendly|phone screen|use on mobile|use on phone|smartphone|responsive|phone view|small screen|tablet)\b/g, " mobile_usage "],
  [/\b(shop address|workshop address|address|location|where is kings|where is the shop|about kings|about shop|company info|workshop name|shop name|business name|bangla name|shagorika|chattogram)\b/g, " shop_info "],
  [/\b(custom color|custom colour|car colors?|car colours?|vehicle colors?|vehicle colours?|17 colors|color presets?|color list|add color|new color)\b/g, " car_colors "],
  [/\b(give discount|apply discount|discount percent|discounts?|percent off|percentage|chhar)\b/g, " discount "],
  [/\b(date range|custom date|remember dates?|14 days|presets?)\b/g, " date_presets "],
];

/** Single-word English + Banglish synonym dictionary -> canonical concept token. */
export const SYNONYM_MAP: Record<string, string> = {
  // Financials & profit
  profit: "profit", profits: "profit", profitable: "profit", lav: "profit", laav: "profit", labh: "profit",
  margin: "profit", surplus: "profit", deficit: "profit", loss: "profit", loksan: "profit",
  income: "profit", ay: "profit", aay: "profit", earning: "profit", earnings: "profit",
  hisab: "summary", hishab: "summary", hisabnikash: "summary", summary: "summary", overview: "summary",
  dashboard: "summary", status: "summary", snapshot: "summary", report: "report", reports: "report",
  statement: "statement", statements: "statement", ledger: "ledger", khatayan: "ledger",

  // Sales
  sale: "sales", sales: "sales", bikri: "sales", bikree: "sales", bikroy: "sales", becha: "sales",
  revenue: "sales", turnover: "sales", billing: "sales", billed: "sales", counter: "sales", sold: "sales",
  sell: "sales", cashin: "sales",
  memo: "memo", memos: "memo", receipt: "memo", receipts: "memo", invoice: "memo",
  invoices: "memo", voucher: "memo", slip: "memo", bill: "memo", bills: "memo", chalan: "memo", challan: "memo",

  // Expenses
  expense: "expense", expenses: "expense", cost: "expense", costs: "expense",
  khoroch: "expense", khoroc: "expense", kharach: "expense", khorcha: "expense",
  spend: "expense", spending: "expense", spent: "expense", overhead: "expense",
  outlay: "expense", outgoing: "expense", cashout: "expense",

  // Dues
  due: "dues", dues: "dues", baki: "dues", bakeya: "dues", pawna: "dues", paona: "dues",
  unpaid: "dues", pending: "dues", owe: "dues", owes: "dues", owing: "dues", owed: "dues",
  debt: "dues", debtor: "dues", debtors: "dues", receivable: "dues", receivables: "dues",
  outstanding: "dues",

  // Payroll & Staff
  salary: "salary", salaries: "salary", payroll: "salary", beton: "salary", betan: "salary",
  wage: "salary", wages: "salary", payout: "salary", advance: "salary", advances: "salary",
  ogrim: "salary", mahina: "salary",
  staff: "staff", staffs: "staff", employee: "staff", employees: "staff",
  mechanic: "staff", mechanics: "staff", technician: "staff", technicians: "staff",
  worker: "staff", workers: "staff", team: "staff", crew: "staff", lok: "staff",
  kormi: "staff", roster: "staff", nid: "staff",

  // Inventory & Stock
  stock: "stock", stocks: "stock", inventory: "stock", part: "stock", parts: "stock",
  item: "stock", items: "stock", spare: "stock", spares: "stock", maal: "stock",
  store: "stock", warehouse: "stock", qty: "stock", quantity: "stock",
  sesh: "zero_stock", shesh: "zero_stock", restock: "zero_stock",

  // Workshop Operations
  jobcard: "jobcard", jobcards: "jobcard", diagnosis: "jobcard", inspection: "jobcard",
  intake: "jobcard", order: "jobcard", orders: "jobcard",
  estimate: "estimate", estimates: "estimate", quote: "estimate", quotes: "estimate",
  quotation: "estimate", quotations: "estimate", proforma: "estimate",

  // Services & Pricing
  service: "service", services: "service", rate: "service", rates: "service",
  charge: "service", charges: "service", price: "service", prices: "service",
  pricing: "service", tariff: "service", fee: "service", fees: "service",
  wash: "service", washing: "service", polish: "service", polishing: "service",
  alignment: "service", dent: "service", denting: "service",
  paint: "service", painting: "service", detailing: "service", mechanical: "service",
  hybrid: "service", ceramic: "service", servicing: "service",

  // Vehicles
  car: "car", cars: "car", vehicle: "car", vehicles: "car", gari: "car",
  automobile: "car", sedan: "car", suv: "car", model: "car", models: "car",
  reg: "car", registration: "car", plate: "car",

  // Payment Channels
  bkash: "bkash", bikash: "bkash",
  nagad: "nagad", nogod: "nagad",
  card: "card", visa: "card", mastercard: "card", pos: "card",
  cash: "cash",

  // Dates
  today: "today", todays: "today", ajker: "today", ajke: "today", aj: "today", aaj: "today", daily: "today",
  yesterday: "yesterday", gotokal: "yesterday", gotosokal: "yesterday", kal: "yesterday",
  monthly: "this_month", mtd: "this_month",
  yearly: "annual_trend", annual: "annual_trend", trend: "annual_trend", trajectory: "annual_trend",

  // Actions / Guides
  print: "print_a4", printing: "print_a4", pdf: "print_a4", a4: "print_a4", letterhead: "print_a4",
  shortcut: "shortcuts", shortcuts: "shortcuts", hotkey: "shortcuts", hotkeys: "shortcuts", keyboard: "shortcuts",
  password: "change_password", pass: "change_password", login: "change_password", logout: "change_password",
  archive: "archive_restore", archived: "archive_restore", deactivate: "archive_restore",
  restore: "archive_restore", delete: "archive_restore", remove: "archive_restore",
  backup: "offline_cloud", offline: "offline_cloud", turso: "offline_cloud", cloud: "offline_cloud",
  vercel: "offline_cloud", sqlite: "offline_cloud", database: "offline_cloud",
  theme: "theme",
  howto: "howto", kivabe: "howto", kemne: "howto", guide: "howto",
  tutorial: "howto", steps: "howto", help: "help_overview",
  recent: "recent", latest: "recent", newest: "recent", last: "recent",
  all: "all", list: "list", directory: "list", catalog: "list", menu: "list",
  add: "create", create: "create", make: "create", new: "create", open: "create", record: "create",
  enter: "create", log: "create", banabo: "create", korbo: "create",
  edit: "edit", update: "edit", modify: "edit", fix: "edit", change: "edit",
  collect: "collect_due", receive: "collect_due", settle: "collect_due",
  formula: "profit_formula", calculate: "profit_formula", calculated: "profit_formula",
  reconciliation: "profit_formula", reconcile: "profit_formula",
  discount: "discount", discounts: "discount",
  colors: "car_colors", colours: "car_colors",
  address: "shop_info", location: "shop_info", chattogram: "shop_info", shagorika: "shop_info",
  smartphone: "mobile_usage", responsive: "mobile_usage", tablet: "mobile_usage",
};

const CANONICAL_VOCAB = Object.keys(SYNONYM_MAP);

/** Fast Damerau-Levenshtein edit distance (with early cutoff at maxDist). */
export function editDistance(a: string, b: string, maxDist = 2): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i]![0] = i;
  for (let j = 0; j <= lb; j++) dp[0]![j] = j;

  for (let i = 1; i <= la; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2]![j - 2]! + cost);
      }
      dp[i]![j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[la]![lb]!;
}

/** Resolves a single word through exact synonym map or fuzzy typo match. */
export function canonicalizeWord(word: string): string {
  const exact = SYNONYM_MAP[word];
  if (exact) return exact;
  if (word.length < 4 || /^\d+$/.test(word)) return word;

  const maxDist = word.length >= 7 ? 2 : 1;
  let bestKey: string | null = null;
  let bestDist = maxDist + 1;

  for (const key of CANONICAL_VOCAB) {
    if (key.length < 4) continue;
    if (key[0] !== word[0] && key[1] !== word[0]) continue;
    const d = editDistance(word, key, maxDist);
    if (d < bestDist) {
      bestDist = d;
      bestKey = key;
      if (d === 1 && word.length < 7) break;
    }
  }
  return bestKey ? SYNONYM_MAP[bestKey]! : word;
}

export interface AnalyzedQuery {
  raw: string;
  normalized: string;
  rawTokens: string[];
  /** Canonical concepts (synonyms + typo-corrected + phrase tokens). */
  concepts: Set<string>;
  /** Meaningful content tokens (with stopwords removed) for entity & KB matching. */
  contentTokens: string[];
  hasHowToSignal: boolean;
}

export function analyzeQuery(raw: string): AnalyzedQuery {
  let clean = raw
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}\s#\-/.+]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  const phraseConcepts: string[] = [];
  for (const [re, replacement] of PHRASE_MAP) {
    const next = clean.replace(re, replacement);
    if (next !== clean) {
      phraseConcepts.push(replacement.trim());
      clean = next;
    }
  }
  clean = clean.replace(/\s+/g, " ").trim();

  const rawTokens = clean.split(" ").filter(Boolean);
  const concepts = new Set<string>(phraseConcepts);
  const contentTokens: string[] = [];

  for (const tok of rawTokens) {
    if (tok.includes("_")) {
      concepts.add(tok);
      contentTokens.push(tok);
      continue;
    }
    if (STOP_WORDS.has(tok)) {
      continue;
    }
    const canon = canonicalizeWord(tok);
    if (canon !== tok) {
      concepts.add(canon);
    } else if (SYNONYM_MAP[tok]) {
      concepts.add(SYNONYM_MAP[tok]!);
    }
    contentTokens.push(tok);
    concepts.add(tok);
  }

  const hasHowToSignal =
    concepts.has("howto") ||
    /\b(guide|tutorial|walkthrough|instructions?)\b/i.test(raw);

  return {
    raw,
    normalized: clean,
    rawTokens,
    concepts,
    contentTokens,
    hasHowToSignal,
  };
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export function shiftDays(iso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export interface ParsedDateRange {
  label: string;
  startDate: string;
  endDate: string;
  isToday: boolean;
}

export function extractDateRange(raw: string, concepts: Set<string>, today: string): ParsedDateRange | null {
  // Explicit YYYY-MM-DD
  const isoMatch = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch && isValidIsoDate(isoMatch[1])) {
    const d = isoMatch[1];
    return { label: formatDateDisplay(d), startDate: d, endDate: d, isToday: d === today };
  }

  // Yesterday / gotokal
  if (concepts.has("yesterday")) {
    const y = shiftDays(today, -1);
    return { label: `Yesterday (${formatDateDisplay(y)})`, startDate: y, endDate: y, isToday: false };
  }

  // Last 7 days / this week
  if (concepts.has("last_7_days")) {
    const start = shiftDays(today, -6);
    return {
      label: `Last 7 Days (${formatDateDisplay(start)} — ${formatDateDisplay(today)})`,
      startDate: start,
      endDate: today,
      isToday: false,
    };
  }

  // Last month / goto mash
  if (concepts.has("last_month")) {
    const r = lastFullMonthRange(today);
    return {
      label: `Last Month (${formatDateDisplay(r.startDate)} — ${formatDateDisplay(r.endDate)})`,
      ...r,
      isToday: false,
    };
  }

  // This month / MTD / ei mash (checked before bare month names so "May I see this month profit?" works)
  if (concepts.has("this_month")) {
    const r = currentMonthToDateRange(today);
    return {
      label: `This Month (${formatDateDisplay(r.startDate)} — ${formatDateDisplay(r.endDate)})`,
      ...r,
      isToday: false,
    };
  }

  // Today / ajker (checked before bare month names so "May I see today's summary?" works)
  if (concepts.has("today")) {
    return { label: `Today (${formatDateDisplay(today)})`, startDate: today, endDate: today, isToday: true };
  }

  // Specific month name + optional year (skip modal verb "may I" / "may we" / "may be")
  const monthInput = raw.replace(/\bmay\s+(?:i|we|you|be|not|have)\b/gi, " ");
  const monthRegex =
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)(?:\s+(\d{4}))?\b/i;
  const mHit = monthInput.match(monthRegex);
  if (mHit) {
    const monthNum = MONTH_INDEX[(mHit[1] ?? "").toLowerCase()];
    if (monthNum) {
      const todayParts = parseIsoParts(today);
      let year = mHit[2] ? Number(mHit[2]) : todayParts.year;
      if (!mHit[2] && monthNum > todayParts.month) {
        year -= 1;
      }
      const startDate = toIsoDate(year, monthNum, 1);
      const endDate = endOfMonth(year, monthNum);
      const prettyMonth = (mHit[1] ?? "").slice(0, 1).toUpperCase() + (mHit[1] ?? "").slice(1).toLowerCase();
      return {
        label: `${prettyMonth} ${year}`,
        startDate,
        endDate,
        isToday: false,
      };
    }
  }

  return null;
}

/** Fuzzy-matches a user query against a list of DB entity names (staff, parts, services, cars). */
export function matchNamedEntity<T>(
  rawQuery: string,
  contentTokens: string[],
  entities: T[],
  getName: (e: T) => string,
  ignoreWords: Set<string>
): T | null {
  const lower = rawQuery.toLowerCase();
  const queryWords = contentTokens.filter((w) => w.length >= 3 && !ignoreWords.has(w) && !w.includes("_"));

  let best: T | null = null;
  let bestScore = 0;

  for (const entity of entities) {
    const name = getName(entity).trim().toLowerCase();
    if (name.length < 2) continue;

    // Exact full-name substring hit gets top score
    if (name.length >= 3 && lower.includes(name)) {
      const score = 100 + name.length;
      if (score > bestScore) {
        bestScore = score;
        best = entity;
      }
      continue;
    }

    // Token + fuzzy-typo token overlap
    const nameParts = name.split(/[\s\-()/]+/).filter((p) => p.length >= 3);
    let score = 0;
    for (const qw of queryWords) {
      for (const np of nameParts) {
        if (qw === np) {
          score += 30;
        } else if (np.includes(qw) && qw.length >= 4) {
          score += 20;
        } else if (qw.length >= 4 && np.length >= 4 && editDistance(qw, np, 1) <= 1) {
          score += 18;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = entity;
    }
  }

  return bestScore >= 18 ? best : null;
}
