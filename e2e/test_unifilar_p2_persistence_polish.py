"""End-to-end Playwright tests for Phase 2 Unifilar persistence & polish (T23)."""
import json
import re

from playwright.sync_api import expect
from test_unifilar_board import part
from test_unifilar_language import unifilar_url  # noqa: F401  (pytest fixture)

SAMPLE_P2_SHORTHAND = "\n".join([
    "[IGA:40A:2P] -> [SPD]",
    "[RCD:40A:30mA:2P:A]",
    "[PIA:10A:1.5mm:T18:15m] -> C1",
    "[PIA:16A:2.5mm:T20:20m] -> C2",
    "[PIA:25A:6mm:T25:15m] -> C3",
])


def open_unifilar_p2(page, unifilar_url, lang="es", code=None, clear_storage=True):  # noqa: F811
    page.goto(unifilar_url + "/analysis.html")
    page.evaluate(
        "([l, c, clear]) => {"
        " if (clear) { localStorage.clear(); }"
        " localStorage.setItem('breakerLang', l);"
        " if (c !== null) { localStorage.setItem('panelsafe_unifilar_code', c); }"
        "}",
        [lang, code if code is not None else SAMPLE_P2_SHORTHAND, clear_storage],
    )
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{unifilar_url}/unifilar/")
    page.wait_for_selector("svg[role='img']")


def test_project_autosave_recovery_toast_reset_and_json_roundtrip(page, unifilar_url, tmp_path):  # noqa: F811
    open_unifilar_p2(page, unifilar_url)

    # Fresh session should not display the recovery toast
    expect(page.locator("[data-testid='recovery-toast']")).to_have_count(0)

    # Edit fields across title block, main feed, and circuit table
    page.locator("#tb-holder").fill("Elena Morales")
    page.locator("#tb-cups").fill("ES0021000098765432ZZ")
    page.locator("#di-length-input").fill("22")
    page.locator("table tbody tr").first.locator("input").nth(0).fill("Iluminación LED Salón")

    # Verify project state is auto-saved under panelsafe_unifilar_project_v1
    saved_raw = page.evaluate("() => localStorage.getItem('panelsafe_unifilar_project_v1')")
    assert saved_raw is not None
    saved = json.loads(saved_raw)
    assert saved["titleBlockData"]["holder"] == "Elena Morales"
    assert saved["titleBlockData"]["cups"] == "ES0021000098765432ZZ"
    assert saved["mainFeedData"]["lengthMeters"] == "22"
    assert saved["savedAt"]

    # Reload page -> restore prompt appears; edits are NOT applied until confirmed
    page.reload()
    page.wait_for_selector("svg[role='img']")
    toast = page.locator("[data-testid='recovery-toast']")
    expect(toast).to_be_visible()
    expect(toast).to_contain_text("Hay un proyecto guardado en este navegador")
    expect(page.locator("#tb-holder")).to_have_value("")

    # Confirm restore -> all edits appear and prompt closes
    page.locator("[data-testid='recovery-restore-btn']").click()
    expect(toast).to_have_count(0)
    expect(page.locator("#tb-holder")).to_have_value("Elena Morales")
    expect(page.locator("#tb-cups")).to_have_value("ES0021000098765432ZZ")
    expect(page.locator("#di-length-input")).to_have_value("22")
    expect(page.locator("table tbody tr").first.locator("input").nth(0)).to_have_value("Iluminación LED Salón")

    # Export JSON
    with page.expect_download() as download_info:
        page.locator("[data-testid='export-json-btn']").click()
    download = download_info.value
    assert download.suggested_filename.endswith(".json")
    exported_path = tmp_path / "exported_project.json"
    download.save_as(str(exported_path))
    exported_data = json.loads(exported_path.read_text(encoding="utf-8"))
    assert exported_data["titleBlockData"]["holder"] == "Elena Morales"
    assert exported_data["mainFeedData"]["lengthMeters"] == "22"

    # Reload again and Discard -> prompt closes, holder stays blank, and saved project key is removed
    page.reload()
    page.wait_for_selector("svg[role='img']")
    expect(toast).to_be_visible()
    page.locator("[data-testid='recovery-toast-dismiss']").click()
    expect(toast).to_have_count(0)
    expect(page.locator("#tb-holder")).to_have_value("")
    assert page.evaluate("() => localStorage.getItem('panelsafe_unifilar_project_v1')") is None

    # Import JSON restores the saved project
    page.locator("[data-testid='import-json-input']").set_input_files(str(exported_path))
    expect(page.locator("#tb-holder")).to_have_value("Elena Morales")
    expect(page.locator("#tb-cups")).to_have_value("ES0021000098765432ZZ")
    expect(page.locator("#di-length-input")).to_have_value("22")
    expect(page.locator("[data-testid='import-json-feedback']")).to_contain_text("JSON")

    # Reset project clears storage and restores default blank holder
    page.locator("[data-testid='reset-project-btn']").click()
    expect(page.locator("#tb-holder")).to_have_value("")
    expect(page.locator("#di-length-input")).to_have_value("15")
    assert page.evaluate("() => localStorage.getItem('panelsafe_unifilar_project_v1')") is None

    # Fresh handoff from analysis.html (new panelsafe_unifilar_code) overrides old saved project
    fresh_code = "[IGA:25A:2P] -> [RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1"
    open_unifilar_p2(page, unifilar_url, code=fresh_code, clear_storage=False)
    expect(page.locator("table tbody tr")).to_have_count(1)
    expect(page.locator("#tb-holder")).to_have_value("")


def test_draggable_svg_labels_persist_and_reset(page, unifilar_url):  # noqa: F811
    open_unifilar_p2(page, unifilar_url)

    # All 5 draggable label groups exist in the SVG
    for testid in ["draggable-di", "draggable-iga", "draggable-spd", "draggable-rcd-0"]:
        expect(page.locator(f"[data-testid='{testid}']")).to_be_visible()
    expect(page.locator("[data-testid^='draggable-pia-']").first).to_be_visible()

    # Drag RCD-0 label group (y=219..253, centered inside the 72vh TransformComponent viewport)
    rcd_group = page.locator("[data-testid='draggable-rcd-0']")
    rcd_group.scroll_into_view_if_needed()
    expect(rcd_group).to_have_attribute("data-offset-x", "0")
    expect(rcd_group).to_have_attribute("data-offset-y", "0")

    box = rcd_group.bounding_box()
    assert box is not None
    start_x = box["x"] + box["width"] / 2
    start_y = box["y"] + box["height"] / 2
    page.mouse.move(start_x, start_y)
    page.mouse.down()
    page.mouse.move(start_x + 45, start_y + 25, steps=6)
    page.mouse.up()

    ox = int(rcd_group.get_attribute("data-offset-x"))
    oy = int(rcd_group.get_attribute("data-offset-y"))
    assert abs(ox) > 10 and abs(oy) > 5, f"Expected non-zero drag offset, got ({ox}, {oy})"

    # Offset persists across reload via localStorage (restored when user confirms) and stays in print
    page.reload()
    page.wait_for_selector("svg[role='img']")
    page.locator("[data-testid='recovery-restore-btn']").click()
    rcd_after_reload = page.locator("[data-testid='draggable-rcd-0']")
    assert int(rcd_after_reload.get_attribute("data-offset-x")) == ox
    assert int(rcd_after_reload.get_attribute("data-offset-y")) == oy

    page.emulate_media(media="print")
    expect(rcd_after_reload).to_have_attribute("transform", f"translate({ox}, {oy})")
    page.emulate_media(media="screen")

    # Reset positions button restores (0, 0)
    page.locator("[data-testid='reset-positions-btn']").click()
    expect(rcd_after_reload).to_have_attribute("data-offset-x", "0")
    expect(rcd_after_reload).to_have_attribute("data-offset-y", "0")


def test_contextual_rebt_tooltips_accessible_and_trilingual(page, unifilar_url):  # noqa: F811
    open_unifilar_p2(page, unifilar_url, lang="es")

    expected_tooltips = [
        ("supply", "ITC-BT-15"),
        ("iga", "UNE-EN 60898"),
        ("spd", "ITC-BT-23"),
        ("rcd", "ITC-BT-24"),
        ("autoconsumo", "RD 244/2019"),
        ("vdrop", "ITC-BT-19"),
    ]
    for tid, ref_substring in expected_tooltips:
        btn = page.locator(f"[data-testid='rebt-tooltip-{tid}']")
        expect(btn).to_be_visible()
        title_attr = btn.get_attribute("title") or ""
        aria_attr = btn.get_attribute("aria-label") or ""
        assert ref_substring in title_attr, f"Missing {ref_substring} in title for {tid}"
        assert ref_substring in aria_attr, f"Missing {ref_substring} in aria-label for {tid}"

    # Click opens tooltip popover; Escape closes it
    page.locator("[data-testid='rebt-tooltip-iga']").click()
    popover = page.locator("[data-testid='rebt-tooltip-popover-iga']")
    expect(popover).to_be_visible()
    expect(popover).to_contain_text("ITC-BT-17")
    page.keyboard.press("Escape")
    expect(popover).to_have_count(0)

    # Switch UI language to EN and FR -> tooltip text updates
    page.locator(".lang-btn-nav", has_text="EN").click()
    assert "Service entrance" in (page.locator("[data-testid='rebt-tooltip-supply']").get_attribute("title") or "")
    page.locator(".lang-btn-nav", has_text="FR").click()
    assert "Dérivation individuelle" in (page.locator("[data-testid='rebt-tooltip-supply']").get_attribute("title") or "")


def test_cie_summary_drawer_copy_and_single_page_print(page, unifilar_url):  # noqa: F811
    open_unifilar_p2(page, unifilar_url, lang="es")
    page.locator("#tb-holder").fill("Sofía Navarro")
    page.locator("#tb-cups").fill("ES0021000011223344CD")

    cie_details = page.locator("[data-testid='cie-summary-details']")
    expect(cie_details).not_to_have_attribute("open", "")

    # Expand CIE Summary Drawer
    page.locator("[data-testid='cie-summary-toggle']").click()
    expect(cie_details).to_have_attribute("open", "")
    cie_body = page.locator("[data-testid='cie-summary-body']")
    expect(cie_body).to_be_visible()
    for text in ["Sofía Navarro", "ES0021000011223344CD", "9.20 kW", "40A / 2P", "TT"]:
        expect(cie_body).to_contain_text(text)

    # Hard contract: table tbody tr count and 6 inputs per row remain exact even when CIE drawer is open
    rows = page.locator("table tbody tr")
    expect(rows).to_have_count(3)
    expect(rows.first.locator("input")).to_have_count(6)

    # Copy CIE Sheet button triggers copied state
    copy_btn = page.locator("[data-testid='copy-cie-btn']")
    copy_btn.click()
    expect(copy_btn).to_contain_text("✓")

    # Print stays strictly 1 A4 landscape page and hides CIE drawer + reset positions button
    page.emulate_media(media="print")
    expect(cie_details).to_be_hidden()
    expect(page.locator("[data-testid='reset-positions-btn']")).to_be_hidden()
    pdf = page.pdf(prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page[^s]", pdf)) == 1


def test_analysis_iga_spd_combi_helper(page, unifilar_url):  # noqa: F811
    page.goto(unifilar_url + "/analysis.html")
    page.evaluate("() => { localStorage.setItem('breakerLang', 'es'); setLanguage('es'); }")

    # Case 1: OVERSURGE next to MCB on rail 1, with NO MAINBREAKER -> helper appears
    combi_board = [
        part("MCB", 40, 1, ocr_text="C32"),
        part("OVERSURGE", 100, 1),
        part("RCD", 180, 1, amperage="40"),
        part("MCB", 260, 1, ocr_text="C16"),
    ]
    page.evaluate(
        "(detected) => {"
        " document.getElementById('results-panel').style.display = 'flex';"
        " components = detected;"
        " populateSidebar();"
        "}",
        combi_board,
    )

    helper = page.locator("[data-testid='iga-spd-combi-helper']")
    expect(helper).to_be_visible()
    combi_btn = page.locator("[data-testid='mark-iga-spd-combi-btn']")
    expect(combi_btn).to_contain_text("Marcar como IGA + SPD Combi")

    # Clicking the helper marks the adjacent MCB as MAINBREAKER and hides the helper
    combi_btn.click()
    expect(helper).to_have_count(0)

    shorthand = page.evaluate("() => serializeToShorthand()")
    assert "[IGA:32A:2P] -> [SPD]" in shorthand
    assert "IGA no detectado" not in shorthand

    # Case 2: Board that already has MAINBREAKER does NOT show the helper
    with_iga = [
        part("MAINBREAKER", 40, 1, ocr_text="C40"),
        part("OVERSURGE", 100, 1),
        part("MCB", 160, 1, ocr_text="C16"),
    ]
    page.evaluate(
        "(detected) => { components = detected; populateSidebar(); }",
        with_iga,
    )
    expect(helper).to_have_count(0)
