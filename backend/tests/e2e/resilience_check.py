"""
FinTrack resilience check (Phase 6): what does the USER see when things go wrong?

Faults are injected on purpose:
  * the browser goes offline           (Playwright context.set_offline)
  * the API answers 500                (Playwright route interception)
  * the API is slow                    (route with a delay)
  * too many failed logins             (the real rate limiter — run on a freshly started server)

Usage: python tests/e2e/resilience_check.py --base http://localhost:3000 --out ../docs/testing
NOTE: the rate-limit step uses up the failed-login allowance for this IP for 15 minutes.
"""
import argparse
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect, TimeoutError as PlaywrightTimeout

parser = argparse.ArgumentParser()
parser.add_argument("--base", default="http://localhost:3000")
parser.add_argument("--out", default=".")
parser.add_argument("--chrome", default=None)
parser.add_argument("--browser", choices=["chromium", "firefox", "moz-firefox", "webkit"], default="chromium",
                    help="Playwright browser; moz-firefox = the installed Firefox over WebDriver BiDi; "
                         "--chrome applies to chromium only")
args = parser.parse_args()
BASE = args.base.rstrip("/")
results = []

def check(test_id, description, condition, detail=""):
    results.append({"id": test_id, "description": description, "passed": bool(condition), "detail": detail})
    print(f"{'PASS' if condition else 'FAIL'}  {test_id}  {description}  {detail}")

def text(locator):
    return locator.inner_text().replace(" ", " ")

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
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.goto(f"{BASE}/login")
    page.fill("#email", "demo@fintrack.test")
    page.fill("#password", "DemoPass123")
    page.click("button[type=submit]")
    page.wait_for_url("**/dashboard")

    # 1. Offline
    page.goto(f"{BASE}/transactions")
    page.wait_for_selector("tbody tr")
    ctx.set_offline(True)
    page.click("#filters button[type=submit]")
    page.wait_for_selector(".state-error")
    msg = text(page.locator(".state-error"))
    check("RES-01", "Offline: list shows a clear error with a 'Try again' button (no blank page)",
          "Cannot reach the server" in msg and page.locator(".state-error button").count() == 1, msg.strip())
    ctx.set_offline(False)
    page.click(".state-error button")
    page.wait_for_selector("tbody tr")
    check("RES-02", "Back online: 'Try again' reloads the data", page.locator("tbody tr").count() > 0)

    # 2. Server error (500) on the dashboard
    page.route("**/api/dashboard/summary*", lambda route: route.fulfill(
        status=500, content_type="application/json",
        body=json.dumps({"error": {"code": "INTERNAL_ERROR", "message": "Something went wrong. Please try again later."}})))
    page.goto(f"{BASE}/dashboard")
    page.wait_for_selector(".state-error")
    check("RES-03", "API 500: dashboard shows the server's safe message and a retry button",
          "Something went wrong" in text(page.locator(".state-error")) and page.locator(".state-error button").count() == 1)
    page.unroute("**/api/dashboard/summary*")
    page.click(".state-error button")
    page.wait_for_selector("#dashboard-content:not(.d-none)")
    check("RES-04", "After the fault is removed, retry shows the dashboard", True)

    # 3. Slow API: a loading indicator is visible while waiting.
    # The answer is HELD (not slept on) until the spinner has been checked, then released. A handler that
    # sleeps blocks this script for the whole delay, so it could only look before or after the wait and
    # the result depended on timing (test defect T-04).
    held = []
    page.route("**/api/accounts*", lambda route: held.append(route))
    page.goto(f"{BASE}/accounts")
    try:
        page.wait_for_selector(".state .spinner-border", state="visible", timeout=5_000)
        spinner_seen = True
    except PlaywrightTimeout:
        spinner_seen = False
    for route in held:
        route.continue_()
    page.unroute("**/api/accounts*")
    page.wait_for_selector("tbody tr", timeout=10_000)
    check("RES-05", "Slow API (answer held back): a loading spinner is shown, then the data",
          spinner_seen and len(held) >= 1, f"{len(held)} request(s) held")

    # 4. Double submit: the Save button is disabled while the request runs
    page.route("**/api/accounts", lambda route: (time.sleep(1.0), route.continue_()) if route.request.method == "POST" else route.continue_())
    page.click("#add-account")
    page.wait_for_selector("#account-modal.show")
    page.fill("#account-name", f"Slow {int(time.time())}")
    save = page.locator("#account-form button[type=submit]")
    save.click()
    disabled_while_busy = save.is_disabled()
    page.wait_for_selector("#account-modal", state="hidden")
    check("RES-06", "Save button is disabled while saving (prevents duplicate records)", disabled_while_busy)
    page.unroute("**/api/accounts")
    ctx.close()

    # 5. Rate limit on login, as the user sees it
    ctx = browser.new_context()
    page = ctx.new_page()
    page.goto(f"{BASE}/login")
    page.fill("#email", "demo@fintrack.test")
    messages = []
    for _ in range(11):
        page.fill("#password", "Wrong-password-1")
        page.click("button[type=submit]")
        page.wait_for_selector("[data-form-error]:not(.d-none)")
        messages.append(text(page.locator("[data-form-error]")).strip())
        page.wait_for_timeout(50)
    check("RES-07", "10 failed logins: generic message each time; 11th: 'Too many requests' shown in the form",
          all("Invalid email or password" in m for m in messages[:10]) and "Too many requests" in messages[10], messages[10])
    page.fill("#password", "DemoPass123")
    page.click("button[type=submit]")
    page.wait_for_timeout(800)
    check("RES-08", "While limited, even the correct password is refused (attacker can't test guesses)",
          "/login" in page.url and "Too many requests" in text(page.locator("[data-form-error]")), page.url)
    ctx.close()
    browser.close()

out = Path(args.out)
out.mkdir(parents=True, exist_ok=True)
summary = {"browser": ENGINE, "passed": sum(r["passed"] for r in results), "failed": sum(not r["passed"] for r in results), "results": results}
(out / "resilience-results.json").write_text(json.dumps(summary, indent=2))
print(f"\n{summary['passed']} passed, {summary['failed']} failed")
sys.exit(0 if summary["failed"] == 0 else 1)
