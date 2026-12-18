# Plays each made-up person through the real page in a browser, at phone and
# desktop width, and saves screenshots plus one printed A4 page.
# Run: python3 test/run-browser.py <app url> <output folder>
import sys, json
from playwright.sync_api import sync_playwright

APP, OUT = sys.argv[1], sys.argv[2]
LIBS = {
    "marked.min.js": "/home/claude/testlibs/marked-12.0.2/package/marked.min.js",
    "purify.min.js": "/home/claude/testlibs/dompurify-3.1.5/package/dist/purify.min.js",
}
sys.path.insert(0, "")
personas = json.loads(open(OUT + "/personas.json").read())
results = {}

def serve_libs(route):
    for name, path in LIBS.items():
        if route.request.url.endswith(name):
            return route.fulfill(path=path, content_type="application/javascript")
    route.continue_()

def run(browser, name, width):
    p = personas[name]
    pg = browser.new_page(viewport={"width": width, "height": 900})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.route("https://cdnjs.cloudflare.com/**", serve_libs)
    pg.goto(APP)
    pg.fill("#nameInput", p["intake"]["name"])
    pg.select_option("#ageBandInput", p["intake"]["ageBand"])
    pg.fill("#locationInput", p["intake"]["location"])
    pg.click("#startBtn")
    pg.wait_for_selector(".bubble.assistant")
    for ans in p["answers"]:
        n = pg.locator(".bubble.assistant").count()
        pg.fill("#userInput", ans)
        pg.click("#sendBtn")
        pg.wait_for_function("(n) => document.querySelectorAll('.bubble.assistant').length > n || document.querySelector('.report')", arg=n, timeout=20000)
    pg.wait_for_selector(".report", timeout=20000)
    # Let lazy pictures load for the screenshot.
    pg.evaluate("document.querySelectorAll('.report img').forEach(i => i.loading = 'eager')")
    pg.wait_for_timeout(1200)
    info = pg.evaluate("""() => {
      const r = document.querySelector('.report');
      return {
        pageWidth: document.documentElement.scrollWidth,
        scoreRows: [...r.querySelectorAll('.score-row')].map(e => e.innerText.replace(/\\s+/g,' ')),
        meters: [...r.querySelectorAll('.meter')].map(e => e.innerText.replace(/\\s+/g,' ')),
        stats: [...r.querySelectorAll('.r-stat')].map(e => e.innerText.replace(/\\s+/g,' ')),
        changes: [...r.querySelectorAll('.r-change h3')].map(e => e.innerText),
        plannerRows: r.querySelectorAll('.plan-row').length,
        drawings: r.querySelectorAll('.r-drawing').length,
        images: [...r.querySelectorAll('.r-activity img')].map(i => i.getAttribute('src') + ' | ' + i.alt),
        activityCards: r.querySelectorAll('.r-activity').length,
        places: (r.querySelector('.r-places') || {}).innerText || null,
        gp: (r.querySelector('.r-gp-text') || {}).innerText || null,
        commitButtons: [...document.querySelectorAll('#commitChoices button')].map(b => b.innerText),
        smallestFont: Math.min(...[...r.querySelectorAll('*')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.offsetParent).map(e => parseFloat(getComputedStyle(e).fontSize))),
      };
    }""")
    info["errors"] = errors
    pg.screenshot(path=f"{OUT}/{name}-{'phone' if width < 600 else 'desktop'}.png", full_page=True)
    pg.locator(".report").screenshot(path=f"{OUT}/report-{name}-{'phone-360px' if width < 600 else 'desktop'}.png")
    return pg, info

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    for name in personas:
        for width in (360, 1100):
            pg, info = run(b, name, width)
            results[f"{name}-{width}"] = info
            if name == "Margaret" and width == 1100:
                pg.emulate_media(media="print")
                pg.pdf(path=f"{OUT}/Margaret-print.pdf", format="A4", print_background=True)
                pg.emulate_media(media="screen")
            if name == "Margaret" and width == 360:
                # Keyboard check: tab through the report and list what gets focus.
                pg.evaluate("document.querySelector('.report').scrollIntoView()")
                pg.focus(".r-listen") if pg.locator(".r-listen").count() else pg.focus(".r-print")
                focused = []
                for _ in range(12):
                    focused.append(pg.evaluate("document.activeElement.tagName + ':' + (document.activeElement.innerText || '').slice(0,40)"))
                    pg.keyboard.press("Tab")
                results["keyboard"] = focused
                # What a screen reader is given for the report.
                results["a11y"] = pg.locator(".report").aria_snapshot()
            pg.close()
    b.close()
open(OUT + "/results.json", "w").write(json.dumps(results, indent=1))
print("done")
