# Listen (words read and voice chosen), Download, and the iframe height messages.
import json, sys
from playwright.sync_api import sync_playwright
APP = sys.argv[1]
P = json.load(open("/home/claude/testout/personas.json"))["Margaret"]
LIBS = {"marked.min.js": "/home/claude/testlibs/marked-12.0.2/package/marked.min.js",
        "purify.min.js": "/home/claude/testlibs/dompurify-3.1.5/package/dist/purify.min.js"}
def libs(route):
    for n, p in LIBS.items():
        if route.request.url.endswith(n): return route.fulfill(path=p, content_type="application/javascript")
    route.continue_()
FAKE_SPEECH = """
window.__spoken = [];
const voices = [
  {name:'Microsoft Hazel Desktop - English (Great Britain)', lang:'en-GB', localService:true},
  {name:'Google UK English Female', lang:'en-GB', localService:false},
  {name:'Microsoft Sonia Online (Natural) - English (United Kingdom)', lang:'en-GB', localService:false},
  {name:'Microsoft Zira Desktop', lang:'en-US', localService:true}];
Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, speak: (u) => { window.__spoken.push({text:u.text, voice:u.voice && u.voice.name}); setTimeout(() => u.onend && u.onend(), 5); },
  cancel: () => {}, addEventListener: () => {} } });
window.SpeechSynthesisUtterance = function (t) { this.text = t; };
"""
def play(pg):
    pg.route("https://cdnjs.cloudflare.com/**", libs)
    pg.fill("#nameInput", "Margaret"); pg.select_option("#ageBandInput", "75-79"); pg.fill("#locationInput", "Swindon")
    pg.click("#startBtn"); pg.wait_for_selector(".bubble.assistant")
    for a in P["answers"]:
        n = pg.locator(".bubble.assistant").count()
        pg.fill("#userInput", a); pg.click("#sendBtn")
        pg.wait_for_function("(n) => document.querySelectorAll('.bubble.assistant').length > n || document.querySelector('.report')", arg=n)
    pg.wait_for_selector(".report")
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    # 1. Listen
    ctx = b.new_context(accept_downloads=True); ctx.add_init_script(FAKE_SPEECH)
    pg = ctx.new_page(); pg.goto(APP); play(pg)
    pg.click(".r-listen"); pg.wait_for_timeout(300)
    spoken = pg.evaluate("window.__spoken")
    text = " ".join(s["text"] for s in spoken)
    print("voice chosen:", {s["voice"] for s in spoken})
    print("reads:", text[:160], "...")
    print("mentions 'Priority' (chart words)?", "Priority" in text, "| has the GP line?", "fall last winter" in text)
    # 2. Download: pick a change, say no to reminders, then download
    pg.locator("#commitChoices button").first.click()
    if pg.locator("#followupNoBtn").is_visible(): pg.click("#followupNoBtn")
    with pg.expect_download() as d: pg.click("#downloadBtn")
    html = open(d.value.path()).read()
    print("download: visual report?", 'class="report"' in html, "| absolute picture links?", APP.rstrip('/') + "/images/hac-dancing.jpg" in html,
          "| stylesheet inside?", ".score-row" in html, "| text version inside?", "Your plan as text" in html, "| no buttons?", "r-print" not in html)
    open("/home/claude/testout/downloaded-plan.html", "w").write(html)
    ctx.close()
    # 3. Inside a frame, as on the WordPress page
    pg = b.new_page(viewport={"width": 390, "height": 800})
    pg.route("https://cdnjs.cloudflare.com/**", libs)
    pg.set_content(f"""<html><body style='margin:0'><h1>WordPress page</h1>
      <iframe id=f src='{APP}' style='width:100%;border:0;height:600px'></iframe>
      <script>window.msgs=[];addEventListener('message',e=>{{window.msgs.push(e.data);if(e.data.type==='hac-height')document.getElementById('f').style.height=e.data.height+'px'}})</script></body></html>""")
    pg.wait_for_timeout(1500)
    fr = pg.frame_locator("#f")
    frame = pg.frames[1]
    msgs = pg.evaluate("window.msgs")
    print("frame: height messages received:", [m['height'] for m in msgs if m['type']=='hac-height'][:3])
    h = pg.evaluate("document.getElementById('f').style.height")
    inner_scroll = frame.evaluate("document.documentElement.scrollHeight > window.innerHeight + 2")
    print("frame resized to", h, "| app scrolls inside the frame (second scrollbar)?", inner_scroll)
    b.close()
