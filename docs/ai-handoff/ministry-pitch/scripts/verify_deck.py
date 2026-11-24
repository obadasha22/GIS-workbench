# -*- coding: utf-8 -*-
"""Verify the built 24-slide HTML, PDF, forbidden-content hygiene, and interactive Playwright controls."""

import os
import re
import sys
import fitz
from playwright.sync_api import sync_playwright

BASE_DIR = r"C:\Users\LENOVO\.gemini\antigravity\brain\34114f41-deed-4729-9493-a34a2d15fd8b"
HTML_PATH = os.path.join(BASE_DIR, "SAAE-Syria-National-GIS-Pitch-Deck-AR.html")
PDF_PATH = os.path.join(BASE_DIR, "SAAE-Syria-National-GIS-Pitch-Deck-AR.pdf")
PREVIEW_DIR = os.path.join(BASE_DIR, "scratch", "deck-preview-ar")
CHROME_EXE = r"C:\Program Files\Google\Chrome\Application\chrome.exe"


def main():
    with open(HTML_PATH, "r", encoding="utf-8") as f:
        html_txt = f.read()

    doc = fitz.open(PDF_PATH)
    pdf_pages = len(doc)
    rect = tuple(round(x, 1) for x in doc[0].rect)
    pngs = sorted(f for f in os.listdir(PREVIEW_DIR) if f.endswith(".png"))

    slide_count = html_txt.count('<section class="slide ')
    has_01_24 = "01 / 24" in html_txt
    has_24_24 = "24 / 24" in html_txt

    html_clean = re.sub(r'data:image/[^"\']+', 'DATA_IMG', html_txt)
    forbidden_pat = (
        r"double-h-design|PostGIS|PMTiles|MapLibre|Cloudflare|Neon|\bSQL\b|EPSG|WebP|"
        r"غير مبني|غير موجود|Test area|Sample admin|Sample member|للتطوير فقط|"
        r"245,000|250,000|30,000|60,000\$|120,000|Founder to decide|34 slides|"
        r"Eight decisions|208 commits|Draft for the founder|\[\$ __\]|500,000 records|500 ألف"
    )
    hits = re.findall(forbidden_pat, html_clean, flags=re.I)

    print(f"PDF_PAGES: {pdf_pages} | RECT: {rect} | PNGS: {len(pngs)}")
    print(f"HTML_SLIDES: {slide_count} | HAS_01_24: {has_01_24} | HAS_24_24: {has_24_24}")
    print(f"FORBIDDEN_HITS: {len(hits)} {hits}")

    errors = []
    if pdf_pages != 24 or len(pngs) != 24 or slide_count != 24:
        errors.append(f"Expected 24 slides/pages/PNGs, got html={slide_count}, pdf={pdf_pages}, pngs={len(pngs)}")
    if hits:
        errors.append(f"Forbidden content leaked: {hits}")

    # Interactive Playwright E2E Check + Overflow Check
    console_errs = []
    page_errs = []
    overflows = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME_EXE, headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto("file:///" + HTML_PATH.replace("\\", "/"), wait_until="networkidle")

        # 1. Check initial counter 01 / 24
        c1 = page.locator("#hudCounter").inner_text().strip()
        assert c1 == "01 / 24", f"Expected '01 / 24', got '{c1}'"

        # 2. Check every slide's scrollHeight/scrollWidth at 1280x720 for clipping overflow
        for i in range(24):
            page.evaluate(f"showSlide({i})")
            ov = page.evaluate("""() => {
                const s = document.querySelector('.slide.active');
                const body = s.querySelector('.slide-body') || s;
                return {
                    sh: s.scrollHeight,
                    ch: s.clientHeight,
                    sw: s.scrollWidth,
                    cw: s.clientWidth,
                    bsh: body ? body.scrollHeight : 0,
                    bch: body ? body.clientHeight : 0
                };
            }""")
            if ov["sh"] > ov["ch"] + 2 or ov["sw"] > ov["cw"] + 2 or ov["bsh"] > ov["bch"] + 2:
                overflows.append((i + 1, ov))

        # 3. Reset to slide 1, test RTL navigation & controls
        page.evaluate("showSlide(0)")
        page.keyboard.press("ArrowLeft")
        c2 = page.locator("#hudCounter").inner_text().strip()
        assert c2 == "02 / 24", f"After ArrowLeft expected '02 / 24', got '{c2}'"
        page.keyboard.press("ArrowRight")
        c3 = page.locator("#hudCounter").inner_text().strip()
        assert c3 == "01 / 24", f"After ArrowRight expected '01 / 24', got '{c3}'"

        # 4. Notes drawer on slide 1, 7, 13, 17, 24
        page.keyboard.press("n")
        assert page.locator("#notesDrawer.open").count() == 1, "Notes drawer did not open on N"
        for s_num in [1, 7, 13, 17, 24]:
            page.evaluate(f"showSlide({s_num - 1})")
            say = page.locator("#ndSay").inner_text().strip()
            proof = page.locator("#ndProof").inner_text().strip()
            qa = page.locator("#ndQa").inner_text().strip()
            assert say and proof and qa, f"Empty note metadata on slide {s_num}"
        page.keyboard.press("n")

        # 5. Grid overview + chapter filter
        page.keyboard.press("g")
        assert page.locator("#stage.grid-mode").count() == 1, "Grid mode did not open on G"
        page.locator(".grid-chapter-bar button", has_text="المقارنة الدولية").click()
        vis_comp = page.evaluate("document.querySelectorAll('.slide:not(.grid-hidden)').length")
        assert vis_comp == 4, f"Expected 4 slides in 'المقارنة', got {vis_comp}"
        page.locator(".grid-chapter-bar button", has_text="الكل (24)").click()
        vis_all = page.evaluate("document.querySelectorAll('.slide:not(.grid-hidden)').length")
        assert vis_all == 24, f"Expected 24 slides in 'الكل', got {vis_all}"
        page.keyboard.press("g")

        # 6. Blank pause curtain + Timer + Progress width on last slide
        page.keyboard.press("b")
        assert page.locator("#blankCurtain.open").count() == 1, "Blank curtain did not open on B"
        page.keyboard.press("b")
        page.keyboard.press("t")
        page.wait_for_timeout(1200)
        t_val = page.locator("#hudTimer").inner_text().strip()
        assert t_val != "00:00", f"Timer did not advance on T, got {t_val}"
        page.keyboard.press("t")
        page.evaluate("showSlide(23)")
        pwidth = page.locator("#progressFill").evaluate("el => el.style.width")
        assert pwidth in ("100%", "100.00%"), f"Expected progressFill 100%, got {pwidth}"

        browser.close()

    print(f"CONSOLE_ERRORS: {len(console_errs)} | PAGE_ERRORS: {len(page_errs)}")
    print(f"OVERFLOWS: {len(overflows)} {overflows}")
    if console_errs or page_errs or overflows or errors:
        print("ERRORS_DETAIL:", errors, console_errs, page_errs, overflows)
        sys.exit(1)
    print("ALL AUTOMATED CHECKS PASSED!")


if __name__ == "__main__":
    main()
