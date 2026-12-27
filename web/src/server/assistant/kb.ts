import { SHOP_INFO } from "@/lib/constants";
import type { AnalyzedQuery } from "./nlu";
import type { AssistantAction, AssistantReply } from "./index";

export interface KnowledgeArticle {
  id: string;
  title: string;
  message: string;
  steps?: string[];
  actions?: AssistantAction[];
  followUps?: string[];
  /** Every concept listed here must be present for this article to qualify. */
  requiredConcepts?: string[];
  /** High-precision primary canonical concepts (+6 points each). */
  primaryConcepts: string[];
  /** Supporting context concepts (+2 points each). */
  boostConcepts?: string[];
  /** If true, matches even without explicit "how to" wording (e.g. shortcuts, password reset, theme, profit formula). */
  directMatch?: boolean;
  /** Minimum score threshold to fire (defaults to 6). */
  minScore?: number;
}

/**
 * Comprehensive Kings Auto Complex Knowledge Base (29 authoritative workflow,
 * accounting, print, security, inventory, payroll, catalog, and troubleshooting topics).
 * Scored deterministically using canonical concepts + paraphrases + typo correction.
 */
export const KNOWLEDGE_BASE: KnowledgeArticle[] = [
  {
    id: "guide_shortcuts",
    title: "Keyboard Shortcuts",
    message: "Kings Auto Complex is engineered for zero-mouse counter velocity:",
    steps: [
      "Ctrl + K — Open Global Search from any screen to jump directly to memos, job cards, staff, services, or parts.",
      "Alt + A (on New Sale Memo) — Add a fresh blank row for another vehicle.",
      "Ctrl + Enter (on New Sale Memo) — Validate all rows and open the Save confirmation dialog.",
      "Enter (on Job Card & Estimate) — Press Enter inside Labor Charge, Diagnosis, or Signature fields to append the next row automatically.",
      "Esc — Close Command Search, Workshop Assistant, or any confirmation dialog immediately.",
    ],
    actions: [
      { label: "New Sale Memo", href: "/sales/new" },
      { label: "New Job Card", href: "/job-cards/new" },
    ],
    followUps: ["How to create a sale memo", "Today's summary", "How to print A4"],
    primaryConcepts: ["shortcuts"],
    boostConcepts: ["keyboard", "fast", "speed", "quick"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_forgot_password",
    title: "Forgot or Reset Password",
    message: "For shop security, forgotten passwords cannot be self-reset over the web. Contact the developer to issue a fresh owner password.",
    steps: [
      "On the Sign-in screen, click \"Forgot password?\" for confirmation.",
      "Contact the developer to reset your credentials securely on the database.",
      "Once signed back in, you can set your own private password anytime under Account Settings.",
    ],
    actions: [{ label: "Account Settings", href: "/account" }],
    followUps: ["How to change password", "Today's summary"],
    primaryConcepts: ["forgot_password"],
    boostConcepts: ["lock", "locked", "reset"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_change_password",
    title: "Change Password & Browser Sessions",
    message: "Updating your password immediately invalidates all other logged-in browsers and locks out brute-force attempts (8 wrong tries = 15-minute lockout).",
    steps: [
      "Click your username (@admin) in the bottom-left corner of the Obsidian sidebar.",
      "Enter your current password, choose a new 8+ character password (12+ online), and save.",
      "Every other browser session is signed out automatically; only your current session stays active.",
    ],
    actions: [{ label: "Open Account Settings", href: "/account" }],
    followUps: ["Forgot password?", "Offline & cloud safety"],
    primaryConcepts: ["change_password"],
    boostConcepts: ["session", "security", "browser", "account"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_shop_info",
    title: `${SHOP_INFO.name} (${SHOP_INFO.banglaName})`,
    message: `${SHOP_INFO.name} — located at ${SHOP_INFO.address}. This internal cockpit manages counter sales, dues, expenses, 15th–14th payroll, parts inventory, A4 estimates, job cards, and profit statements.`,
    actions: [
      { label: "Dashboard", href: "/" },
      { label: "Reports Hub", href: "/reports" },
    ],
    followUps: ["Today's summary", "Show services & prices", "Show staff list"],
    primaryConcepts: ["shop_info"],
    boostConcepts: ["chattogram", "shagorika", "bangla"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_profit_formula",
    title: "How Profit & Statements Are Calculated",
    message: "Every Taka is computed with exact decimal precision (Decimal.js) in Asia/Dhaka date boundaries—zero floating-point rounding drift.",
    steps: [
      "Net Profit = Counter Sales + Dues Collected − Shop Expenses − Staff Salaries.",
      "Counter Sales sums exact paid amounts from main_sale (Cash, bKash, Nagad, Card).",
      "Dues Collected attributes each partial or full due payment to the exact calendar date it was received.",
      "Unpaid sales without a due record are listed on Dues until they are fully paid.",
    ],
    actions: [
      { label: "Monthly Statement", href: "/reports/monthly" },
      { label: "Month-to-Month", href: "/reports/month-to-month" },
    ],
    followUps: ["Today's summary", "This month profit", "12-month profit trend"],
    requiredConcepts: ["profit_formula"],
    primaryConcepts: ["profit_formula"],
    boostConcepts: ["decimal", "profit", "statement"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_theme",
    title: "Light Workspace & Carbon Night-Shift Mode",
    message: "Switch effortlessly between warm Alabaster Light mode (ideal for daytime counter glare) and Carbon Night-Shift Dark mode.",
    steps: [
      "Click the Moon / Sun icon in the top-right corner of the command bar.",
      "Your theme preference saves automatically in your browser.",
      "Printing (Ctrl + P / Print A4) always outputs crisp black-on-white letterhead regardless of dark mode.",
    ],
    followUps: ["How to print A4", "Keyboard shortcuts"],
    primaryConcepts: ["theme"],
    boostConcepts: ["dark", "night", "light", "moon", "sun"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_offline_cloud",
    title: "Offline Shop PC, Cloud Sync & Data Retention",
    message: "Kings Auto Complex works both 100% offline on the shop PC (local SQLite) and live online via Vercel + Turso cloud SQLite—preserving full legacy Django table compatibility.",
    steps: [
      "Zero external CDN dependencies: fonts, Phosphor icons, logos, and this Workshop Assistant run locally with zero API fees.",
      "On Vercel + Turso Free tier, your workshop data is retained indefinitely (5 GB storage holds decades of memos, easily 10+ years of workshop history).",
      "Locally on the shop PC, copying the single SQLite file backs up every sale, due, expense, salary, stock row, and job card.",
    ],
    actions: [{ label: "Dashboard", href: "/" }],
    followUps: ["Today's summary", "Legacy Django URLs"],
    primaryConcepts: ["offline_cloud"],
    boostConcepts: ["backup", "turso", "vercel", "sqlite", "internet", "retention", "storage"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_global_search",
    title: "Global Command Search (Ctrl + K)",
    message: "Jump anywhere in the workshop in under a second from the top search bar or by pressing Ctrl + K.",
    steps: [
      "Press Ctrl + K (or click \"Search memos, reg, staff...\" in the top bar).",
      "Type any Memo #, mobile number, vehicle registration, job card order, staff name, service name, or part name.",
      "Use Quick Jump tiles when the box is empty to open New Sale Memo, Job Card, Estimate, Dues, Payroll, or Monthly Statement directly.",
    ],
    followUps: ["Keyboard shortcuts", "Today's summary"],
    primaryConcepts: ["global_search"],
    boostConcepts: ["command", "jump"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_legacy_django",
    title: "Legacy Django Compatibility & Redirects",
    message: "All 73 old Django URLs permanently redirect to their upgraded Next.js pages without altering data, and the database schema stays 100% compatible with the original Django app as rollback.",
    actions: [{ label: "Reports Hub", href: "/reports" }],
    followUps: ["Offline & cloud safety", "Today's summary"],
    primaryConcepts: ["legacy_django"],
    boostConcepts: ["redirect", "rollback", "migration"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_mobile_usage",
    title: "Using Kings Auto Complex on Mobile",
    message: "Every screen—Dashboard, Sales, Dues, Expenses, Payroll, Stock, Job Cards, and Reports—adapts cleanly to 390px smartphones with zero horizontal page overflow.",
    steps: [
      "Tap the menu icon in the top-left corner to open the full Obsidian navigation drawer.",
      "Tap the gold Assistant icon in the top-right bar anytime to check today's profit, dues, or stock from your phone.",
      "Sign in on your phone browser using your owner credentials—your Vercel link stays synced live with the counter.",
    ],
    followUps: ["Today's summary", "Pending dues"],
    primaryConcepts: ["mobile_usage"],
    boostConcepts: ["responsive", "tablet", "drawer"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_returning_customer",
    title: "Returning Customer Auto-Fill & 01 Mobile Prefix",
    message: "On New Sale Memo, the mobile field starts with \"01\" for fast Bangladesh number entry and automatically recognizes returning vehicles.",
    steps: [
      "Type the customer's full 11-digit mobile number (01XXXXXXXXX) in the Sale Memo row.",
      "If that customer has visited before, a gold banner appears showing their last vehicle, color, and registration.",
      "Click \"Fill Vehicle Details\" to populate Car Name, Color, and Registration in 1 click—walk-in customers can leave it as \"01\".",
    ],
    actions: [{ label: "New Sale Memo", href: "/sales/new" }],
    followUps: ["How to create a sale memo", "How discounts work"],
    primaryConcepts: ["returning_customer"],
    boostConcepts: ["prefix", "autofill", "repeat"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_discount",
    title: "Discounts & Partial Payments on Sale Memos",
    message: "Apply a discount in taka to each car row while automatically computing net payable and any remaining customer due.",
    steps: [
      "Select a service on New Sale Memo to auto-fill its Gross Total.",
      "Type the discount in taka in Disc ৳ (up to the row's total); Net Payable updates immediately.",
      "Enter the actual Amount Paid—if Paid is less than Net Payable, the exact shortfall is automatically recorded as a Customer Due without overwriting older dues.",
    ],
    actions: [{ label: "New Sale Memo", href: "/sales/new" }],
    followUps: ["How to collect dues", "How to create a sale memo"],
    primaryConcepts: ["discount"],
    boostConcepts: ["percent", "percentage", "net", "shortfall", "howto"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_car_colors",
    title: "Vehicle Color Presets & Custom Colors",
    message: "New Sale Memo includes 17 standard workshop vehicle colors plus an instant Custom Color mode for rare finishes.",
    steps: [
      "Open the Color dropdown on any row in New Sale Memo to pick from the 17 workshop presets (White, Pearl, Silver, Black, Champagne, etc.).",
      "Choose \"Custom Color...\" at the bottom of the list to type any custom shade name.",
      "Click the × button beside the custom input anytime to return to the preset dropdown.",
    ],
    actions: [
      { label: "New Sale Memo", href: "/sales/new" },
      { label: "Cars Directory", href: "/cars" },
    ],
    followUps: ["Show saved cars", "How to create a sale memo"],
    primaryConcepts: ["car_colors"],
    boostConcepts: ["custom", "preset"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_negative_stock",
    title: "Negative Stock Protection",
    message: "Stock Sell movements automatically deduct live inventory and block any sale that would push quantity below zero.",
    steps: [
      "Open Inventory → Stock Register → Buy / Sell Stock.",
      "Select the part to see its live available quantity immediately.",
      "If you try to sell more units than available, the system blocks the move and tells you the exact available stock so you can restock first.",
    ],
    actions: [
      { label: "Buy / Sell Stock", href: "/stock/move" },
      { label: "Stock Register", href: "/stock" },
    ],
    followUps: ["Zero-stock parts", "How to buy/sell stock"],
    primaryConcepts: ["negative_stock"],
    boostConcepts: ["deduct", "insufficient", "stock"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_date_presets",
    title: "Date Range Presets & 14-Day Memory",
    message: "Every report screen remembers its own selected date window independently for 14 days and blocks backwards date ranges.",
    steps: [
      "Use quick preset buttons (Today, This Month, Last Month, 15th–14th) on Monthly Statement, Sales Range, or Expenses Range.",
      "Each report stores its own separate range preference so changing Sales Range never messes up your Monthly Statement dates.",
      "Clicking Print A4 automatically loads every matching row (?all=1) before opening the print dialog so multi-page ledgers never miss records.",
    ],
    actions: [
      { label: "Monthly Statement", href: "/reports/monthly" },
      { label: "Sales Date Range", href: "/sales?tab=range" },
    ],
    followUps: ["How to print A4", "This month profit"],
    primaryConcepts: ["date_presets"],
    boostConcepts: ["remember", "range", "report"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_reports_overview",
    title: "Financial Reports Hub",
    message: "Kings Auto Complex includes 4 audited print-ready financial views under Reports:",
    steps: [
      "Monthly Statement (/reports/monthly) — Reconciled Sales + Dues Collected − Expenses − Salaries = Net Profit for any date window, plus payment-status breakdown.",
      "Month-to-Month (/reports/month-to-month) — Compare multiple months side by side with net margins.",
      "Sales by Service (/sales?tab=by-service) — Revenue leaderboard grouped by workshop service category.",
      "Expense Date Range (/expenses?tab=range) — Auditable overhead ledger with A4 printing.",
    ],
    actions: [
      { label: "Open Reports Hub", href: "/reports" },
      { label: "Monthly Statement", href: "/reports/monthly" },
    ],
    followUps: ["This month profit", "12-month profit trend", "Top services this month"],
    primaryConcepts: ["reports_hub"],
    boostConcepts: ["report", "statement"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_edit_delete_sale",
    title: "Deleting a Sale Memo Row Safely",
    message: "Deleting a sale always asks for confirmation first and cleans up its linked due and due-payment history automatically.",
    steps: [
      "Open Counter → Sales Ledger and locate the sale row (Today, Date Range, or All Sales).",
      "Click the red Trash icon in the Actions column and confirm in the dialog.",
      "Any linked customer due and due-collection records for that sale are removed automatically so your Monthly Statement stays reconciled.",
    ],
    actions: [{ label: "Sales Ledger", href: "/sales?tab=today" }],
    followUps: ["Recent memos", "Today's sales"],
    requiredConcepts: ["edit_delete_sale"],
    primaryConcepts: ["edit_delete_sale"],
    boostConcepts: ["sales", "memo", "howto"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_edit_delete_expense",
    title: "Editing or Deleting an Expense",
    message: "You can edit an expense's description or Taka amount without losing its original entry date, or delete it with confirmation.",
    steps: [
      "Open Money → Expenses (Today, Date Range, or All Expenses).",
      "Click the Pencil icon to update the description or amount—its original date stays locked cleanly.",
      "Click the Trash icon and confirm to remove an erroneous expense entry.",
    ],
    actions: [{ label: "Open Expenses", href: "/expenses?tab=today" }],
    followUps: ["Today's expenses", "How to record expenses"],
    requiredConcepts: ["edit_delete_expense"],
    primaryConcepts: ["edit_delete_expense"],
    boostConcepts: ["expense", "howto"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_edit_salary",
    title: "Editing or Deleting a Salary Payment",
    message: "Editing a salary payment excludes its previous amount before checking the 15th–14th period cap so it never double-counts; deleting returns the balance to that payroll period.",
    steps: [
      "Open Money → Salary & Payroll to browse all salary disbursements.",
      "Click the Pencil icon to adjust the amount or date—paid status recalculates accurately for the selected 15th–14th cycle.",
      "Click the Trash icon to delete a payment and restore the remaining balance for that staff member.",
    ],
    actions: [
      { label: "Salary Payments", href: "/salary" },
      { label: "Staff Overview", href: "/salary/staff" },
    ],
    followUps: ["Salary status", "How payroll works"],
    requiredConcepts: ["edit_salary"],
    primaryConcepts: ["edit_salary"],
    boostConcepts: ["salary", "howto"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_archive",
    title: "Safe Archiving vs Deleting Staff & Services",
    message: "Staff members and services with past memos or salary history cannot be hard-deleted—archive them instead to keep every historical statement intact.",
    steps: [
      "Open Setup → Staff or Setup → Services.",
      "Click Archive on any staff member or service with history to hide them from new counter forms.",
      "Toggle or view archived items anytime and click Restore to reactivate them with 1 click.",
    ],
    actions: [
      { label: "Manage Staff", href: "/staff" },
      { label: "Manage Services", href: "/services" },
    ],
    followUps: ["Show archived staff & services", "Show staff list"],
    primaryConcepts: ["archive_restore"],
    boostConcepts: ["staff", "service", "howto"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_setup_catalog",
    title: "Adding or Editing Staff, Services & Cars",
    message: "Manage your workshop staff roster, service rate card, and vehicle directory under the Setup section in the sidebar.",
    steps: [
      "Staff (Setup → Staff → + Add Staff) — Save Name, Mobile, NID, and Monthly Salary for automatic 15th–14th payroll.",
      "Services (Setup → Services → + Add Service) — Set the service name and default Taka rate (auto-fills on New Sale Memo).",
      "Cars (Setup → Cars → + Add Car) — Maintain saved vehicle models and default finishes.",
    ],
    actions: [
      { label: "Manage Staff", href: "/staff" },
      { label: "Manage Services", href: "/services" },
      { label: "Cars Directory", href: "/cars" },
    ],
    followUps: ["Show staff list", "Show services & prices", "How to archive staff"],
    primaryConcepts: ["setup_catalog"],
    boostConcepts: ["staff", "service", "car", "create", "edit", "howto"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_estimate",
    title: "Create & Print an A4 Estimate / Quote",
    message: "Estimates are browser-only customer quotation sheets designed to print cleanly on 1 A4 page without saving unconfirmed quotes into your accounting ledger.",
    steps: [
      "Click Estimate in the top bar (or Counter → Estimate / Quote).",
      "Fill in customer & vehicle details, then add service/parts lines with quantities and unit rates (press Enter to add rows).",
      "Click Print A4 for an official black-on-white Kings Auto Complex letterhead quotation, or Reset to clear for the next customer.",
    ],
    actions: [{ label: "Open Estimate Builder", href: "/estimates/new" }],
    followUps: ["How to create a Job Card", "Show services & prices"],
    requiredConcepts: ["estimate"],
    primaryConcepts: ["estimate"],
    boostConcepts: ["print_a4", "howto", "create"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_print",
    title: "A4 Dealership Letterhead Printing",
    message: "All reports, job cards, and estimates include an automatic black-on-white A4 portrait print stylesheet with the Kings Auto Complex bilingual banner.",
    steps: [
      "Look for the dark \"Print A4\" button on Monthly Statement, Month-to-Month, Sales Date Range, Expenses Date Range, Job Card View, or Estimate Builder.",
      "Sidebar, topbar, search, and this Assistant hide automatically on paper—never wasting dark ink.",
      "On paginated date-range ledgers, clicking Print A4 automatically loads all rows first so nothing is cut off.",
    ],
    actions: [
      { label: "Monthly Statement", href: "/reports/monthly" },
      { label: "Estimate Builder", href: "/estimates/new" },
    ],
    followUps: ["Date range presets", "This month profit"],
    requiredConcepts: ["print_a4"],
    primaryConcepts: ["print_a4"],
    boostConcepts: ["howto", "report", "statement"],
    directMatch: true,
    minScore: 6,
  },
  {
    id: "guide_sale_memo",
    title: "How to Create a Sale Memo",
    message: "Record single or multi-service vehicle checkouts with automatic service charges, discounts, and partial due tracking:",
    steps: [
      "Click + New Sale in the top bar (or Counter → New Sale Memo).",
      "Choose staff and enter mobile (01XXXXXXXXX)—returning vehicles auto-match so you can fill car details in 1 click.",
      "Pick a primary service (and add extra services or co-staff right on the same car row—Gross Total sums automatically), adjust Discount (৳) or Amount Paid, and choose Cash, bKash, Nagad, Card, or Unpaid.",
      "Press Alt + A (or + Add Row) for another vehicle, then press Ctrl + Enter or click Confirm & Save.",
    ],
    actions: [
      { label: "New Sale Memo", href: "/sales/new" },
      { label: "Today's Sales", href: "/sales?tab=today" },
    ],
    followUps: ["Keyboard shortcuts", "How discounts work", "Today's sales"],
    primaryConcepts: ["memo", "sales"],
    boostConcepts: ["howto", "create", "checkout"],
    minScore: 7,
  },
  {
    id: "guide_dues",
    title: "How to Collect Partial or Full Customer Dues",
    message: "Every due collection is validated (must be > 0 and ≤ remaining) and logged with its exact payment date so daily & monthly profit statements stay auditable.",
    steps: [
      "Open Money → Customer Dues from the sidebar.",
      "Search by car name, mobile number, or Memo #, or switch between Outstanding and Fully Paid.",
      "Type any Taka amount to take an installment (or click Full) and click Receive. The bill stays on Dues, listing each installment and what is left, until it is fully paid—already-settled dues cannot be double-collected.",
    ],
    actions: [{ label: "Open Customer Dues", href: "/dues" }],
    followUps: ["Pending dues", "Biggest due customer", "Today's summary"],
    primaryConcepts: ["collect_due", "dues"],
    boostConcepts: ["howto", "partial", "receive"],
    minScore: 7,
  },
  {
    id: "guide_jobcard",
    title: "How to Create & Print a Workshop Job Card",
    message: "Job Cards save permanently in the database and print on a clean 1-page A4 dealership form covering all 3 workshop sections.",
    steps: [
      "Click Job Card in the top bar (or Counter → Job Cards → + New Job Card).",
      "Enter customer info and vehicle specifications (Chassis, Engine, Model, Year, Reg).",
      "Fill (1) Customer Requests & Labor Charges, (2) Diagnosis & Inspection, and (3) Issue from Store & Demand from Workshop—press Enter on the last field to add rows fast.",
      "Click Save Job Card, then click Print A4 from the saved order page.",
    ],
    actions: [
      { label: "New Job Card", href: "/job-cards/new" },
      { label: "All Job Cards", href: "/job-cards" },
    ],
    followUps: ["Latest job cards", "How to create an Estimate"],
    primaryConcepts: ["jobcard"],
    boostConcepts: ["howto", "create", "print_a4"],
    minScore: 7,
  },
  {
    id: "guide_salary",
    title: "How Staff Payroll (15th–14th Cycle) Works",
    message: "Kings Auto Complex runs payroll from the 15th of each month to the 14th of the next month with live paid/remaining tracking.",
    steps: [
      "Open Money → Salary & Payroll → Pay Salary.",
      "Pick a staff member and period (defaults to the current 15th–14th window) to see monthly salary, paid so far, and remaining balance live.",
      "Enter an advance or full settlement and save—status stays Advance/Remaining until the full period salary is paid.",
    ],
    actions: [
      { label: "Pay Salary", href: "/salary/pay" },
      { label: "Staff Salary Overview", href: "/salary/staff" },
    ],
    followUps: ["Salary status", "Who hasn't been paid?", "Show staff list"],
    primaryConcepts: ["salary", "salary_cycle"],
    boostConcepts: ["howto", "create"],
    minScore: 7,
  },
  {
    id: "guide_stock",
    title: "How to Add Parts & Buy/Sell Stock",
    message: "Maintain your parts catalog with unit cost and sale pricing, then record Buy (Stock IN) or Sell (Stock OUT) transactions.",
    steps: [
      "Add new parts under Inventory → Parts & Items → + Add Item.",
      "Open Inventory → Stock Register → Buy / Sell Stock to add incoming purchases or deduct sold/used parts.",
      "You can also edit live quantities inline in Stock Register and click Save.",
    ],
    actions: [
      { label: "Buy / Sell Stock", href: "/stock/move" },
      { label: "Parts & Items", href: "/items" },
      { label: "Stock Register", href: "/stock" },
    ],
    followUps: ["Zero-stock parts", "Total stock value", "Negative stock protection"],
    primaryConcepts: ["stock_move", "stock"],
    boostConcepts: ["howto", "create"],
    minScore: 7,
  },
  {
    id: "guide_expense",
    title: "How to Add & Print Daily Shop Expenses",
    message: "Log one or multiple overhead/petty-cash lines together and print clean date-range expense ledgers.",
    steps: [
      "Click Expense in the top bar (or Money → Expenses → Add Expenses).",
      "Choose the expense date, add as many rows as needed (description + Taka amount), and save.",
      "Switch to the Date Range tab under Expenses and click Print A4 for an auditable expense printout.",
    ],
    actions: [
      { label: "Add Expenses", href: "/expenses/new" },
      { label: "Today's Expenses", href: "/expenses?tab=today" },
    ],
    followUps: ["Today's expenses", "Biggest expenses this month"],
    primaryConcepts: ["expense"],
    boostConcepts: ["howto", "create"],
    minScore: 7,
  },
  {
    id: "guide_help",
    title: `${SHOP_INFO.name} Assistant — Zero-AI Live Guide`,
    message: "I am a 100% deterministic, zero-AI workshop assistant built directly into your database. I answer live financial numbers and workflow questions in English or Banglish—even offline with zero API cost.",
    steps: [
      "Live Profit & Cash Flow: \"Today's summary\", \"Yesterday's profit\", \"This month profit\", \"Compare this month vs last month\", \"Nov 2026 profit\", \"12-month trend\", \"Best month\".",
      "Payments & Lookups: \"bKash today\", \"Nagad & Card today\", \"Memo #1430\", \"Job card 1\", \"01712345678\", \"X Corolla sales\".",
      "Dues, Payroll & Stock: \"baki koto\", \"Biggest debtor\", \"Who hasn't been paid?\", \"Salary Sumon\", \"Zero-stock parts\", \"Stock value\", \"Oil filter stock\".",
      "How-To Guides: \"Keyboard shortcuts\", \"How to print A4\", \"How discounts work\", \"Forgot password\", \"Offline & Turso backup\".",
    ],
    actions: [
      { label: "Dashboard", href: "/" },
      { label: "Reports Hub", href: "/reports" },
    ],
    followUps: ["Today's summary", "This month profit", "Pending dues", "Salary status", "Zero-stock parts"],
    primaryConcepts: ["help_overview"],
    boostConcepts: ["features", "capabilities"],
    directMatch: true,
    minScore: 6,
  },
];

/**
 * Scores every Knowledge Base article against the analyzed query.
 * Only fires when either:
 * - the user asked a genuine "how to / guide / steps" question, OR
 * - the article allows directMatch (e.g. shortcuts, password, theme, offline/cloud, profit formula, estimate).
 */
export function matchKnowledgeBase(aq: AnalyzedQuery): AssistantReply | null {
  let bestArticle: KnowledgeArticle | null = null;
  let bestScore = 0;

  for (const art of KNOWLEDGE_BASE) {
    if (!art.directMatch && !aq.hasHowToSignal) continue;

    if (art.requiredConcepts && !art.requiredConcepts.every((rc) => aq.concepts.has(rc))) {
      continue;
    }

    let score = 0;
    for (const pc of art.primaryConcepts) {
      if (aq.concepts.has(pc)) score += 6;
    }
    for (const bc of art.boostConcepts ?? []) {
      if (aq.concepts.has(bc)) score += 2;
    }

    // Bonus when user asks a how-to question and the article is a workflow guide
    if (aq.hasHowToSignal && (art.boostConcepts?.includes("howto") ?? false)) {
      score += 2;
    }

    const threshold = art.minScore ?? 6;
    if (score >= threshold && score > bestScore) {
      bestScore = score;
      bestArticle = art;
    }
  }

  if (!bestArticle) return null;

  return {
    intent: bestArticle.id,
    title: bestArticle.title,
    message: bestArticle.message,
    steps: bestArticle.steps,
    actions: bestArticle.actions,
    followUps: bestArticle.followUps,
  };
}
