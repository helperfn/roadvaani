"""End-to-end check in headless Chrome with a scripted fake microphone.
Usage: python3 tests/e2e.py http://localhost:3000   (the app must already be running)
"""
import sys, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"

MOCKS = """
window.__queue = []; window.__spoken = [];
class MockSR { start(){ const n = window.__queue.shift();
  setTimeout(() => { if (!n) { this.onerror && this.onerror({error:'no-speech'}); this.onend && this.onend(); return; }
    const res = {isFinal:true, 0:{transcript:n.t, confidence:(n.c===undefined?0.9:n.c)}};
    this.onresult && this.onresult({resultIndex:0, results:[res]}); this.onend && this.onend(); }, 30); }
  abort(){} }
window.SpeechRecognition = window.webkitSpeechRecognition = MockSR;
window.SpeechSynthesisUtterance = function(t){ this.text = t; };
Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices(){return [];}, cancel(){}, speak(u){ window.__spoken.push(u.text); setTimeout(()=>u.onend && u.onend(), 20); } } });
"""

fails = 0
def check(name, cond, extra=""):
    global fails
    print(("ok   - " if cond else "FAIL - ") + name + (("  " + str(extra)) if (extra and not cond) else ""))
    if not cond: fails += 1

def reports(page): return page.evaluate("JSON.parse(localStorage.getItem('roadvaani.reports.v1')||'[]')")
def run(page, utter, wait=600):
    page.evaluate("(q)=>{window.__queue.push(...q); window.__spoken.length=0;}", utter)
    page.click('#mic'); page.wait_for_timeout(wait)
    page.wait_for_function("!document.querySelector('#mic').className.includes('listening')", timeout=15000)
def idle(page): page.wait_for_function("window.RoadVaani.state.busy === false", timeout=20000)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width":390,"height":844}, geolocation={"latitude":12.9177,"longitude":77.6238}, permissions=["geolocation"])
    ctx.add_init_script(MOCKS)
    page = ctx.new_page(); errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL); page.wait_for_selector('#mic')

    h = page.evaluate("document.querySelector('#mic').getBoundingClientRect().height")
    check("mic button is at least 40% of screen height", h >= 0.4*844 - 2, h)
    page.screenshot(path="/tmp/rv_home.png")

    # 1 happy path (English)
    run(page, [{"t":"Pothole, left lane, very deep"}, {"t":"yes"}]); idle(page)
    r = reports(page)
    check("english report saved", len(r)==1 and r[0]["hazard"]=="pothole" and r[0]["severity"]=="severe" and r[0]["lat"] is not None, r)
    sp = page.evaluate("window.__spoken")
    check("read-back spoken before sending", any("Say yes to send" in s for s in sp) and any("Reported. ID" in s for s in sp), sp)
    check("replies are under 12 words", all(len(s.split()) < 12 for s in sp), sp)

    # 2 noise: two low-confidence tries then tap buttons
    run(page, [{"t":"mumble","c":0.3},{"t":"mumble","c":0.2}]); idle(page)
    sp = page.evaluate("window.__spoken")
    check("noisy twice -> asks again then shows tap buttons", sum("Too noisy" in s for s in sp)==2 and page.is_visible('#icons'), sp)
    page.click('#iconGrid .icon-btn:nth-child(2)'); page.wait_for_selector('#card'); page.click('#btnSend'); idle(page)
    check("tap fallback saves a streetlight report", reports(page)[0]["hazard"]=="streetlight", reports(page)[:1])

    # 3 misheard: user says no three times
    run(page, [{"t":"pothole"},{"t":"no"},{"t":"pothole"},{"t":"nahi"},{"t":"pothole"},{"t":"illa"}], 1500); idle(page)
    sp = page.evaluate("window.__spoken")
    check("three rejections -> tap buttons", page.is_visible('#icons') and sum("tell me again" in s for s in sp)>=2, sp)
    n_before = len(reports(page))

    # 4 unknown hazard: asks once, accepts one word
    run(page, [{"t":"Road is weird"},{"t":"garbage"},{"t":"yes"}], 1200); idle(page)
    sp = page.evaluate("window.__spoken")
    check("unknown -> asks, accepts one-word answer", any("pothole, streetlight, garbage" in s for s in sp) and reports(page)[0]["hazard"]=="garbage", sp)

    # 5 plate
    run(page, [{"t":"violation KA zero one A B one two three four"},{"t":"yes"}], 1200); idle(page)
    r = reports(page)[0]
    check("plate violation saved", r.get("type")=="violation" and r.get("plate")=="KA01AB1234", r)
    check("plate read back character by character", any("K A 0 1 A B 1 2 3 4" in s for s in page.evaluate("window.__spoken")))

    # 6 invalid plate then repeat
    run(page, [{"t":"violation K A one two"},{"t":"violation KA zero two C D nine eight seven six"},{"t":"yes"}], 1500); idle(page)
    sp = page.evaluate("window.__spoken")
    check("invalid plate -> asks to repeat -> accepts good one", any("valid number plate" in s for s in sp) and reports(page)[0].get("plate")=="KA02CD9876", sp)

    # 7 Hindi script -> Hindi replies
    run(page, [{"t":"सड़क पर गहरा गड्ढा है"},{"t":"हाँ"}], 1200); idle(page)
    sp = page.evaluate("window.__spoken")
    check("hindi in -> hindi out", reports(page)[0]["lang"]=="hi" and any("भेजने के लिए" in s for s in sp), sp)

    # 8 Hinglish + landmark
    run(page, [{"t":"Silk Board ke paas bada gaddha hai"},{"t":"haan"}], 1200); idle(page)
    r = reports(page)[0]
    check("hinglish understood with landmark", r["hazard"]=="pothole" and r["severity"]=="big" and r["landmark"]=="Silk Board", r)

    # 9 silence stops listening
    run(page, [], 800); idle(page)
    check("silence -> says it heard nothing and stops", any(("didn't hear" in s) or ("सुनाई नहीं" in s) for s in page.evaluate("window.__spoken")))   # reply is in Hindi: the last speaker used Hindi

    # 10 demo phrase with auto-send countdown
    page.click('summary'); page.click('.phrase:nth-child(1)'); page.wait_for_selector('#card')
    page.wait_for_timeout(5200); idle(page)
    check("silence for 4s counts as yes (demo phrase)", reports(page)[0]["transcript"].startswith("Pothole, left lane"))

    # 11 list ordering and map
    page.click('.tabbtn[data-tab=list]')
    page.evaluate("window.confirm = () => true"); page.click('#btnClear')
    check("clear empties the list", reports(page) == [])
    page.click('#btnSample'); page.wait_for_timeout(200)
    first = page.inner_text('#list li:first-child')
    check("list shows the 4-report Silk Board spot first", "Pothole" in first and "4 reports" in first, first)
    page.click('.tabbtn[data-tab=map]'); page.wait_for_timeout(800)
    mk = page.evaluate("document.querySelectorAll('#map .leaflet-interactive').length")
    check("map draws markers for spots", mk >= 6, mk)
    page.screenshot(path="/tmp/rv_map.png")
    page.click('.tabbtn[data-tab=list]'); page.screenshot(path="/tmp/rv_list.png")

    # 12 no GPS -> asks for landmark
    ctx2 = b.new_context(viewport={"width":390,"height":844}); ctx2.add_init_script(MOCKS)
    p2 = ctx2.new_page(); p2.goto(URL); p2.wait_for_selector('#mic')
    run(p2, [{"t":"pothole"},{"t":"Indiranagar metro"},{"t":"yes"}], 2500); idle(p2)
    sp = p2.evaluate("window.__spoken")
    r = reports(p2)
    check("no GPS -> asks for landmark and saves it", any("landmark" in s for s in sp) and r and r[0]["landmark"]=="Indiranagar metro" and r[0]["lat"] is None, (sp, r))

    check("no JavaScript errors on the page", not errors, errors)
    b.close()

print("\nFAILED" if fails else "\nall e2e checks passed"); sys.exit(1 if fails else 0)
