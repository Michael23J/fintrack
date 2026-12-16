"""
FinTrack end-to-end browser check (Phase 5).

Drives a real browser (Chromium by default; --browser firefox or webkit) through complete user journeys against a running
FinTrack server and records PASS/FAIL for each step. It also watches for:
  * Content-Security-Policy violations (securitypolicyviolation events)
  * JavaScript errors and console errors
  * horizontal overflow on a 375 px phone screen

Usage (server must be running, DB migrated and seeded):
    pip install playwright && playwright install chromium
    python tests/e2e/browser_journey.py --base http://localhost:3000 --out ../docs/testing/screenshots
    python tests/e2e/browser_journey.py --browser moz-firefox --out <folder>   (the installed Firefox)

Exit code 0 only if every check passed.
"""
import argparse
import json
import random
import string
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument("--base", default="http://localhost:3000")
parser.add_argument("--out", default="screenshots")
parser.add_argument("--chrome", default=None, help="path to a Chrome/Chromium executable (optional)")
parser.add_argument("--browser", choices=["chromium", "firefox", "moz-firefox", "webkit"], default="chromium",
                    help="Playwright browser; moz-firefox = the installed Firefox over WebDriver BiDi; "
                         "--chrome applies to chromium only")
args = parser.parse_args()
BASE = args.base.rstrip("/")
OUT = Path(args.out)
OUT.mkdir(parents=True, exist_ok=True)

results = []          # (id, description, passed, detail)
problems = []         # console errors, page errors
csp_log = []          # every CSP violation Chrome reports, on every page visited

def check(test_id, description, condition, detail=""):
    results.append((test_id, description, bool(condition), detail))
    print(f"{'PASS' if condition else 'FAIL'}  {test_id}  {description}  {detail}")

# Records CSP violations inside the page (standard securitypolicyviolation event, every browser),
# so we can read them back.
CSP_WATCHER = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
"""

# Firefox reports a CSP block as a page error ("The page's settings blocked ..."). It is a CSP report,
# not a JavaScript error, and the securitypolicyviolation watcher above records the same event,
# so these messages are checked there (E2E-27/28) instead of in E2E-29.
FIREFOX_CSP_MESSAGE = "settings blocked"

def browser_network_log(message):
    """WebKit logs "Fetch API cannot load <url> due to access control checks." for every request it
    cancels because the page is being left, and Playwright reports that browser message as a page
    error. It is not an exception in FinTrack's code: api.js catches the rejected request (D-09).
    Same-origin pages have no cross-origin requests, so the message can only mean a cancelled one."""
    return "Fetch API cannot load" in message and "due to access control checks" in message

def watch(page, label):
    page.add_init_script(CSP_WATCHER)
    # Chrome logs every 4xx response as "Failed to load resource". The journey triggers some on
    # purpose (validation 400, duplicate 409, logged-out 401), so those are not counted as problems.
    page.on("console", lambda m: csp_log.append(f"[{label}] {m.text}") if "Content Security Policy" in m.text else None)
    page.on("console", lambda m: problems.append(f"[{label}] console.{m.type}: {m.text}")
            if m.type == "error" and not m.text.startswith("Failed to load resource: the server responded with a status of 4") else None)
    page.on("pageerror", lambda e: problems.append(f"[{label}] pageerror: {e}")
            if FIREFOX_CSP_MESSAGE not in str(e) and not browser_network_log(f"{e.name}: {e.message}") else None)

def csp_violations(page):
    try:
        return page.evaluate("window.__csp || []")
    except Exception:
        return []

def screenshot(page, path, **options):
    """page.screenshot() without the CSP reports the screenshot itself causes.

    To take a screenshot Playwright adds its own inline <style> to the page. Chrome lets the test
    tool bypass the CSP; Firefox and WebKit block that style and report it like a page violation
    (checked: on a loaded page there are no reports until the screenshot is taken). Reports raised
    while the screenshot is taken therefore come from the tool and are removed; the page is already
    loaded and idle at that moment, so a report of its own would have been raised before."""
    seen = (len(csp_violations(page)), len(csp_log), len(problems))
    page.screenshot(path=path, **options)
    page.wait_for_timeout(250)  # the browser delivers its reports asynchronously
    page.evaluate("n => { if (window.__csp) window.__csp.length = n; }", seen[0])
    del csp_log[seen[1]:]
    problems[seen[2]:] = [p for p in problems[seen[2]:] if "Content Security Policy" not in p]

def text(page, selector):
    """inner_text with non-breaking spaces (from Intl.NumberFormat) turned into normal spaces."""
    return page.inner_text(selector).replace("\u00a0", " ").replace("\u202f", " ")

def no_overflow(page):
    return page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

suffix = "".join(random.choices(string.ascii_lowercase + string.digits, k=8))
EMAIL = f"e2e.{suffix}@test.dev"
PASSWORD = "Journey123"
NEW_PASSWORD = "Journey456"
XSS_DESCRIPTION = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'

with sync_playwright() as p:
    launch = {}
    if args.browser == "chromium":
        launch["args"] = ["--no-sandbox"]
        if args.chrome:
            launch["executable_path"] = args.chrome
    if args.browser == "moz-firefox":
        browser = p.firefox.launch(channel="moz-firefox")
    else:
        browser = getattr(p, args.browser).launch(**launch)
    ENGINE = f"{args.browser} {browser.version}"
    print(f"Browser: {ENGINE}")

    # ------------------------------------------------------------------ journey 1: new user
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    watch(page, "journey")

    page.goto(f"{BASE}/dashboard")
    check("E2E-01", "Anonymous visit to /dashboard redirects to login", "/login?next=%2Fdashboard" in page.url, page.url)

    page.goto(f"{BASE}/register")
    page.fill("#fullName", "Journey Tester")
    page.fill("#email", EMAIL)
    page.fill("#password", PASSWORD)
    page.fill("#confirmPassword", "Mismatch123")
    page.click("button[type=submit]")
    check("E2E-02", "Register: mismatched confirmation shows a field error, no request",
          page.locator("#confirmPassword.is-invalid").count() == 1 and "/register" in page.url)

    page.fill("#confirmPassword", PASSWORD)
    page.click("button[type=submit]")
    page.wait_for_url("**/accounts")
    page.wait_for_selector(".toast")
    check("E2E-03", "Register: success logs in, lands on Accounts with a welcome toast", "Welcome" in page.locator(".toast").first.inner_text())
    check("E2E-04", "Accounts: empty state shown for a new user", page.locator(".state").count() == 1)

    # Re-check after Phase 7 (defect D-06): without any account a transaction cannot be saved, so
    # the form must say so and must not offer a Save button that only leads to "Must be a number."
    page.goto(f"{BASE}/transactions")
    page.wait_for_selector(".state")
    page.click("#add-transaction")
    page.wait_for_selector("#transaction-modal.show")
    check("E2E-34", "No accounts yet: the transaction form shows 'You need an account first' and Save is disabled",
          page.locator("#no-accounts-hint").is_visible() and page.locator("#transaction-form button[type=submit]").is_disabled())
    page.goto(f"{BASE}/accounts")
    page.wait_for_selector(".state")

    def add_account(name, currency, opening):
        page.click("#add-account")
        page.wait_for_selector("#account-modal.show")
        page.fill("#account-name", name)
        page.select_option("#account-currency", currency)
        page.fill("#account-opening", opening)
        page.click("#account-form button[type=submit]")
        page.wait_for_selector("#account-modal", state="hidden")

    add_account("Main card", "UZS", "1000000")
    add_account("Dollar wallet", "USD", "200")
    page.wait_for_selector("tbody tr >> nth=1")
    check("E2E-05", "Accounts: two accounts created and listed with balances",
          page.locator("tbody tr").count() == 2 and "UZS 1,000,000.00" in text(page, "tbody"))

    page.click("#add-account")
    page.wait_for_selector("#account-modal.show")
    page.fill("#account-name", "main CARD")
    page.click("#account-form button[type=submit]")
    page.wait_for_selector("#account-form [data-form-error]:not(.d-none)")
    check("E2E-06", "Accounts: duplicate name shows the server's 409 message in the form",
          "already have an account" in text(page, "#account-form [data-form-error]"))
    page.click("#account-modal .modal-footer button[data-bs-dismiss=modal]")
    page.wait_for_selector("#account-modal", state="hidden")

    # Transactions
    page.goto(f"{BASE}/transactions")
    page.wait_for_selector(".state")
    page.click("#add-transaction")
    page.wait_for_selector("#transaction-modal.show")
    page.fill("#t-amount", "-5")
    page.fill("#t-date", "1999-12-31")  # a browser date input can't hold 2026-02-30, so use a date the API rejects
    page.click("#transaction-form button[type=submit]")
    page.wait_for_selector("#transaction-form .is-invalid")
    invalid = page.eval_on_selector_all("#transaction-form .is-invalid", "els => els.map(e => e.name)")
    check("E2E-07", "Transactions: server validation errors shown next to amount and date", "amount" in invalid and "occurredOn" in invalid, str(invalid))

    check("E2E-07b", "New transaction preselects an account in the main currency (UZS)",
          "UZS" in page.locator("#t-account option:checked").inner_text())
    page.select_option("#t-account", label="Main card (UZS)")
    page.fill("#t-amount", "45000")
    page.fill("#t-date", "2026-11-10")
    page.select_option("#t-category", label="Food & groceries")
    page.fill("#t-description", XSS_DESCRIPTION)
    page.click("#transaction-form button[type=submit]")
    page.wait_for_selector("#transaction-modal", state="hidden")
    page.wait_for_selector("tbody tr")

    page.click("#add-transaction")
    page.wait_for_selector("#transaction-modal.show")
    page.click("label[for=t-income]")  # Bootstrap toggle buttons: the visible part is the label
    page.select_option("#t-account", label="Main card (UZS)")
    page.fill("#t-amount", "5000000")
    page.fill("#t-date", "2026-11-01")
    page.select_option("#t-category", label="Salary")
    page.fill("#t-description", "November salary")
    page.click("#transaction-form button[type=submit]")
    page.wait_for_selector("#transaction-modal", state="hidden")
    page.wait_for_selector("tbody tr >> nth=1")

    xss_flag = page.evaluate("window.__xss")
    check("E2E-08", "XSS: HTML/script in a description is shown as text and NOT executed",
          xss_flag is None and "<script>" in text(page, "tbody"), f"window.__xss={xss_flag}")
    check("E2E-09", "Transactions: income shown with +, expense with −",
          "+ UZS 5,000,000.00" in text(page, "tbody") and "− UZS 45,000.00" in text(page, "tbody"), repr(text(page, "tbody")[:300]))

    page.select_option("#f-type", "expense")
    page.click("#filters button[type=submit]")
    # (wait_for_function can't be used: our CSP blocks eval, which it relies on)
    expect(page.locator("tbody tr")).to_have_count(1)
    check("E2E-10", "Filter by type=expense returns 1 row and is kept in the URL", "type=expense" in page.url, page.url)
    page.reload()
    page.wait_for_selector("tbody tr")
    check("E2E-11", "Filters survive a page reload", page.locator("tbody tr").count() == 1 and page.input_value("#f-type") == "expense")

    # CSV export (FR-17): a real file download that follows the filters on screen (type=expense).
    with page.expect_download() as download_info:
        page.click("#export-csv")
    download = download_info.value
    csv_path = OUT / "e2e-export.csv"
    download.save_as(csv_path)
    csv_lines = csv_path.read_text(encoding="utf-8-sig").strip().splitlines()
    page.wait_for_selector(".toast:has-text('CSV file downloaded.')")
    check("E2E-36", "Export CSV downloads a .csv file with only the filtered rows (type=expense)",
          download.suggested_filename.startswith("fintrack-transactions-") and download.suggested_filename.endswith(".csv")
          and csv_lines[0] == "Date,Type,Amount,Currency,Account,Category,Description"
          and len(csv_lines) == 2 and ",expense,45000.00,UZS," in csv_lines[1],
          f"{download.suggested_filename}: {csv_lines}")

    page.click("#reset-filters")
    page.fill("#f-from", "2026-12-01")
    page.fill("#f-to", "2026-01-01")
    page.click("#filters button[type=submit]")
    page.wait_for_selector("#filters [data-form-error]:not(.d-none)")
    check("E2E-12", "Invalid filter range (from > to) shows the API's validation message", True)
    check("E2E-37", "Export CSV is disabled while the filters are invalid (nothing to export)", page.is_disabled("#export-csv"))
    page.click("#reset-filters")
    page.wait_for_selector("tbody tr >> nth=1")

    # Budgets
    page.goto(f"{BASE}/budgets?month=2026-11")
    page.wait_for_selector(".state")
    page.click("#add-budget")
    page.wait_for_selector("#budget-modal.show")
    page.select_option("#b-category", label="Food & groceries")
    page.fill("#b-limit", "50000")
    page.click("#budget-form button[type=submit]")
    page.wait_for_selector(".budget-status")
    status_text = text(page, ".budget-status")
    check("E2E-13", "Budget: 45,000 of 50,000 (90%) is shown as 'Almost used'", "Almost used" in status_text and "90" in text(page, "#budgets-list"), status_text)

    # Dashboard
    page.goto(f"{BASE}/dashboard")
    page.fill("#month", "2026-11")
    page.dispatch_event("#month", "change")
    page.wait_for_selector("#dashboard-content:not(.d-none)")
    page.wait_for_selector("#category-chart-area canvas")
    check("E2E-14", "Dashboard: KPI totals match the transactions entered",
          text(page, "#kpi-income") == "UZS 5,000,000.00" and text(page, "#kpi-expenses") == "UZS 45,000.00"
          and text(page, "#kpi-net") == "UZS 4,955,000.00",
          f"{text(page, '#kpi-income')} / {text(page, '#kpi-expenses')} / {text(page, '#kpi-net')}")
    check("E2E-15", "Dashboard: both charts rendered (2 canvases)", page.locator("canvas").count() == 2)
    check("E2E-16", "Dashboard: total balance in base currency, USD shown separately",
          text(page, "#kpi-balance") == "UZS 5,955,000.00" and "USD 200.00" in text(page, "#kpi-balance-sub"),
          f"{text(page, '#kpi-balance')} / {text(page, '#kpi-balance-sub')}")

    # D-09: leave the dashboard from the menu while its requests are still running. Firefox cancels
    # those requests with a network error; that must not become "Cannot reach the server" or an
    # uncaught error (Chrome does not cancel them, so there this check passes either way).
    errors_before = len(problems)
    for name in ("transactions", "accounts", "budgets"):
        page.goto(f"{BASE}/dashboard", wait_until="commit")
        page.click(f"a.nav-link[href='/{name}']")
        page.wait_for_url(f"**/{name}")
    page.wait_for_timeout(800)
    leave_errors = problems[errors_before:]
    check("E2E-38", "Leaving a page while it is still loading shows no 'Cannot reach the server' error (D-09)",
          not leave_errors and page.locator(".toast:has-text('Cannot reach the server')").count() == 0,
          "\n".join(leave_errors))

    # Profile: categories, password, logout/login
    page.goto(f"{BASE}/profile")
    page.wait_for_selector("#category-list .list-group")
    page.fill("#c-name", "Pets")
    page.click("#category-form button[type=submit]")
    page.wait_for_selector("#category-list >> text=Pets")
    check("E2E-17", "Profile: new category added", True)
    food_delete = page.locator("button[aria-label='Delete Food & groceries']")
    check("E2E-18", "Profile: delete is disabled for a category in use", food_delete.is_disabled())

    # Phase 7 (UI-06): the confirmation dialog really guards deletes. "Pets" is unused, so it can be deleted.
    page.click("button[aria-label='Delete Pets']")
    page.wait_for_selector(".modal.show")
    page.click(".modal.show >> text=Cancel")
    page.wait_for_selector(".modal.show", state="detached")  # the page also has a hidden #rename-modal
    page.reload()
    page.wait_for_selector("#category-list .list-group")
    check("E2E-30", "Delete confirmation: Cancel keeps the category (still there after reload)",
          page.locator("#category-list >> text=Pets").count() == 1)
    page.click("button[aria-label='Delete Pets']")
    page.wait_for_selector(".modal.show")
    page.click(".modal.show .modal-footer .btn-danger")
    page.wait_for_selector("#category-list >> text=Pets", state="detached")
    page.reload()
    page.wait_for_selector("#category-list .list-group")
    check("E2E-31", "Delete confirmation: confirming deletes the category (gone after reload)",
          page.locator("#category-list >> text=Pets").count() == 0)

    page.fill("#pw-current", PASSWORD)
    page.fill("#pw-new", NEW_PASSWORD)
    page.fill("#pw-confirm", NEW_PASSWORD)
    page.click("#password-form button[type=submit]")
    page.wait_for_selector(".toast >> text=Password changed")
    check("E2E-19", "Profile: password changed", True)

    # Re-check after Phase 7 (defects D-04, D-05): budgets keep their own currency when the main
    # currency changes, so the page text must not claim otherwise, and copying last month's UZS
    # budget must never create a USD budget with the same number (UZS 50,000 is not USD 50,000).
    page.select_option("#p-currency", "USD")
    page.click("#profile-form button[type=submit]")
    page.wait_for_selector(".toast >> text=Profile saved")
    page.goto(f"{BASE}/budgets?month=2026-11")
    page.wait_for_selector(".budget-status")
    intro = text(page, "#budget-intro")
    check("E2E-32", "Main currency now USD: the UZS budget is unchanged and the page does not say only USD counts",
          "UZS 50,000.00" in text(page, "#budgets-list") and "Only expenses in USD" not in intro, intro)
    page.goto(f"{BASE}/budgets?month=2026-12")
    page.wait_for_selector(".state")
    page.click("text=Copy last month's budgets")
    page.wait_for_selector(".toast")
    page.wait_for_timeout(800)
    december = text(page, "#budgets-list")
    check("E2E-33", "Copying last month's UZS budget never creates a USD budget with the same number",
          "USD 50,000.00" not in december, december[:120])

    page.click(".ft-navbar .dropdown-toggle")
    page.click("text=Log out")
    page.wait_for_url("**/login")
    page.goto(f"{BASE}/transactions")
    check("E2E-20", "After logout, protected pages redirect to login", "/login" in page.url)

    page.goto(f"{BASE}/login?next=https://evil.example/steal")
    page.fill("#email", EMAIL)
    page.fill("#password", PASSWORD)
    page.click("button[type=submit]")
    page.wait_for_selector("[data-form-error]:not(.d-none)")
    check("E2E-21", "Old password rejected with a generic message", "Invalid email or password" in text(page, "[data-form-error]"))
    page.fill("#password", NEW_PASSWORD)
    page.click("button[type=submit]")
    page.wait_for_url("**/dashboard")
    check("E2E-22", "Open redirect blocked: ?next=https://evil.example ends on /dashboard", page.url.endswith("/dashboard"), page.url)

    # Session expiry while on a page -> api.js redirects to login with ?next=
    page.goto(f"{BASE}/accounts")
    page.wait_for_selector("tbody tr")
    ctx.clear_cookies()
    page.check("#show-archived")
    page.wait_for_url("**/login?next=*")
    check("E2E-23", "Expired session during use: redirected to login with ?next=", "next=%2Faccounts" in page.url, page.url)

    journey_csp = [c for c in csp_log if c.startswith("[journey]")]
    check("E2E-24", "No CSP violations on any page during the journey", not journey_csp, "\n".join(journey_csp))
    ctx.close()

    # ------------------------------------------------------------------ screenshots (demo data)
    for label, viewport in (("desktop", {"width": 1366, "height": 900}), ("mobile", {"width": 375, "height": 812})):
        ctx = browser.new_context(viewport=viewport)
        page = ctx.new_page()
        watch(page, label)
        page.goto(f"{BASE}/login")
        screenshot(page, str(OUT / f"{label}-login.png"), full_page=True)
        page.fill("#email", "demo@fintrack.test")
        page.fill("#password", "DemoPass123")
        page.click("button[type=submit]")
        page.wait_for_url("**/dashboard")
        overflow_pages = []
        all_csp = []
        for name, ready in (("dashboard", "#category-chart-area canvas"), ("transactions", "tbody tr"),
                            ("accounts", "tbody tr"), ("budgets", ".budget-status"), ("profile", "#category-list .list-group")):
            page.goto(f"{BASE}/{name}")
            page.wait_for_selector(ready)
            page.wait_for_timeout(600)  # let charts finish their animation
            screenshot(page, str(OUT / f"{label}-{name}.png"), full_page=True)
            if not no_overflow(page):
                overflow_pages.append(name)
            all_csp += csp_violations(page)
        if label == "mobile":
            page.goto(f"{BASE}/dashboard")
            page.click(".navbar-toggler")
            page.wait_for_selector("#main-nav.show")
            screenshot(page, str(OUT / "mobile-menu-open.png"))
            check("E2E-25", "Mobile (375px): navbar collapses into a working menu", page.locator("#main-nav.show").count() == 1)
            check("E2E-26", "Mobile (375px): no page scrolls sideways", not overflow_pages, str(overflow_pages))
        all_csp += [c for c in csp_log if c.startswith(f"[{label}]")]
        check(f"E2E-{27 if label == 'desktop' else 28}", f"{label}: no CSP violations on any page", not all_csp, json.dumps(all_csp))
        ctx.close()

    # Re-check after Phase 7: the smallest common phone width (320 px). The page itself never scrolled
    # sideways, but the transactions table was 33 px wider than its box, hiding part of the amount
    # and the Edit/Delete buttons behind a horizontal scroll inside the table.
    ctx = browser.new_context(viewport={"width": 320, "height": 700})
    page = ctx.new_page()
    watch(page, "narrow")
    page.goto(f"{BASE}/login")
    page.fill("#email", "demo@fintrack.test")
    page.fill("#password", "DemoPass123")
    page.click("button[type=submit]")
    page.wait_for_url("**/dashboard")
    too_wide = []
    for name in ("transactions", "accounts"):
        page.goto(f"{BASE}/{name}")
        page.wait_for_selector("tbody tr")
        widths = page.evaluate("""() => [...document.querySelectorAll('table')].map(t => {
            const box = t.closest('.table-responsive') || t.parentElement;
            return [t.scrollWidth, box.clientWidth]; })""")
        too_wide += [f"{name}: table {w}px in a {b}px box" for w, b in widths if w > b + 1]
    check("E2E-35", "Phone width 320px: tables fit their box (amounts and Edit/Delete visible without sideways scrolling)",
          not too_wide, "; ".join(too_wide))
    ctx.close()

    browser.close()

check("E2E-29", "No JavaScript errors or console errors in any run", not problems, "\n".join(problems))

summary = {"browser": ENGINE, "passed": sum(r[2] for r in results), "failed": sum(not r[2] for r in results), "total": len(results),
           "results": [{"id": r[0], "description": r[1], "passed": r[2], "detail": r[3]} for r in results]}
(OUT / "e2e-results.json").write_text(json.dumps(summary, indent=2))
print(f"\n{summary['passed']} passed, {summary['failed']} failed, of {summary['total']}")
sys.exit(0 if summary["failed"] == 0 else 1)
