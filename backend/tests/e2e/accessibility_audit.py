"""
FinTrack automated accessibility audit (Phase 6).

Runs axe-core (Deque) against every page — and the main dialogs — in a real
Chromium browser, using the WCAG 2.0/2.1 level A and AA rule sets.

Note on CSP: axe-core has to be injected into the page as a script. FinTrack's CSP
(correctly) forbids that, so ONLY this audit browser context uses Playwright's
bypass_csp option. The application and its CSP are unchanged.

Usage (server running, demo data seeded):
    python tests/e2e/accessibility_audit.py --base http://localhost:3000 --out ../docs/testing
Exit code 0 only if no violations were found.
"""
import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--base", default="http://localhost:3000")
parser.add_argument("--out", default=".")
parser.add_argument("--chrome", default=None)
parser.add_argument("--browser", choices=["chromium", "firefox", "moz-firefox", "webkit"], default="chromium",
                    help="Playwright browser; moz-firefox = the installed Firefox over WebDriver BiDi; "
                         "--chrome applies to chromium only")
args = parser.parse_args()
BASE = args.base.rstrip("/")
AXE = Path(__file__).resolve().parents[2] / "node_modules" / "axe-core" / "axe.min.js"
TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]
# axe-core is loaded with evaluate(), not as an inline <script> tag: the strict CSP blocks inline
# scripts, and Firefox (unlike Chrome) does not let the test tool bypass the CSP.
AXE_SOURCE = AXE.read_text(encoding="utf-8") + "\n;true"

def audit(page, name):
    page.evaluate(AXE_SOURCE)
    result = page.evaluate("tags => axe.run(document, { runOnly: { type: 'tag', values: tags } })", TAGS)
    violations = [{
        "page": name,
        "rule": v["id"],
        "impact": v["impact"],
        "help": v["help"],
        "nodes": [n["target"] for n in v["nodes"]][:5],
        "count": len(v["nodes"]),
    } for v in result["violations"]]
    print(f"{name:28} passes={len(result['passes']):3}  violations={len(violations)}  incomplete={len(result['incomplete'])}")
    for v in violations:
        print(f"    - [{v['impact']}] {v['rule']}: {v['help']} ({v['count']} element(s)) e.g. {v['nodes'][0]}")
    return {"page": name, "passes": len(result["passes"]), "violations": violations,
            "incomplete": [i["id"] for i in result["incomplete"]]}

report = []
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
    ctx = browser.new_context(viewport={"width": 1366, "height": 900}, bypass_csp=True)
    page = ctx.new_page()

    for public in ("login", "register"):
        page.goto(f"{BASE}/{public}")
        report.append(audit(page, public))

    page.goto(f"{BASE}/login")
    page.fill("#email", "demo@fintrack.test")
    page.fill("#password", "DemoPass123")
    page.click("button[type=submit]")
    page.wait_for_url("**/dashboard")

    for name, ready in (("dashboard", "#category-chart-area canvas"), ("transactions", "tbody tr"),
                        ("accounts", "tbody tr"), ("budgets", ".budget-status"), ("profile", "#category-list .list-group")):
        page.goto(f"{BASE}/{name}")
        page.wait_for_selector(ready)
        page.wait_for_timeout(500)
        report.append(audit(page, name))

    # Dialogs and error states
    page.goto(f"{BASE}/transactions")
    page.wait_for_selector("tbody tr")
    page.click("#add-transaction")
    page.wait_for_selector("#transaction-modal.show")
    page.fill("#t-amount", "-1")
    page.click("#transaction-form button[type=submit]")
    page.wait_for_selector("#transaction-form .is-invalid")
    report.append(audit(page, "transaction form + errors"))

    page.goto(f"{BASE}/accounts")
    page.wait_for_selector("tbody tr")
    page.click("button[aria-label='Delete Cash']")
    page.wait_for_selector(".modal.show")
    page.wait_for_timeout(300)
    report.append(audit(page, "delete confirmation"))
    browser.close()

total = sum(len(r["violations"]) for r in report)
out = Path(args.out)
out.mkdir(parents=True, exist_ok=True)
(out / "accessibility-results.json").write_text(json.dumps({"browser": ENGINE, "rulesets": TAGS, "violations_total": total, "pages": report}, indent=2))
print(f"\nTotal violations: {total}")
sys.exit(0 if total == 0 else 1)
