"""Regressions found by the December 2026 unifilar audit."""
import json

from playwright.sync_api import expect
from test_unifilar_language import unifilar_url  # noqa: F401  (pytest fixture)

PROJECT_KEY = "panelsafe_unifilar_project_v1"
BOARD = "\n".join([
    "[IGA:40A:2P] -> [SPD]",
    "[RCD:40A:30mA:2P]",
    "[PIA:10A:1.5mm:T18] -> C1",
    "[PIA:16A:2.5mm:T20] -> C2",
    "[PIA:25A:6mm:T25] -> C3",
])


def open_page(page, url, code=None, draft=None, handoff_ts=None):
    """Opens the generator with a clean browser plus the given handoff and saved draft."""
    page.goto(url + "/analysis.html")
    page.evaluate(
        "([code, draft, ts, key]) => {"
        " localStorage.clear(); localStorage.setItem('breakerLang', 'es');"
        " if (code) localStorage.setItem('panelsafe_unifilar_code', code);"
        " if (ts) localStorage.setItem('panelsafe_unifilar_handoff_ts', ts);"
        " if (draft) localStorage.setItem(key, JSON.stringify(draft));"
        "}",
        [code, draft, handoff_ts, PROJECT_KEY],
    )
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(url + "/unifilar/")
    page.wait_for_selector("svg[role='img']")


def draft(**extra):
    return {"textCode": BOARD, "titleBlockData": {"holder": "Borrador Antiguo"}, **extra}


def saved_holder(page):
    raw = page.evaluate("k => localStorage.getItem(k)", PROJECT_KEY)
    return json.loads(raw)["titleBlockData"]["holder"] if raw else None


def test_a_malformed_project_opens_instead_of_blanking_the_page(page, unifilar_url, tmp_path):  # noqa: F811
    bad = draft(mainFeedData={"material": {"x": 1}}, metadataValues={"installer_company": {"a": 1}})
    open_page(page, unifilar_url, draft=bad)
    page.locator("[data-testid='recovery-restore-btn']").click()
    expect(page.locator("#tb-holder")).to_have_value("Borrador Antiguo")
    expect(page.locator("#di-material-select")).to_have_value("Cu")

    bad_file = tmp_path / "bad.json"
    bad_file.write_text(json.dumps({**bad, "titleBlockData": {"holder": ["x"]}}), encoding="utf-8")
    page.locator("[data-testid='import-json-input']").set_input_files(str(bad_file))
    expect(page.locator("#tb-holder")).to_have_value("")
    expect(page.locator("svg[role='img']")).to_be_visible()


def test_a_rendering_failure_shows_a_way_back(page, unifilar_url):  # noqa: F811
    # "constructor" is a region name no list has, but every JS object does.
    open_page(page, unifilar_url, draft=draft(selectedRegion="constructor"))
    page.locator("[data-testid='recovery-restore-btn']").click()
    expect(page.locator("[data-testid='crash-screen']")).to_be_visible()
    assert saved_holder(page) == "Borrador Antiguo"


def test_editing_does_not_answer_the_restore_question(page, unifilar_url):  # noqa: F811
    open_page(page, unifilar_url, draft=draft())
    toast = page.locator("[data-testid='recovery-toast']")
    page.locator("#tb-holder").fill("Trabajo Nuevo")
    expect(toast).to_be_visible()
    expect(toast).to_contain_text("no se guardan")
    assert saved_holder(page) == "Borrador Antiguo"

    # Restoring over new work asks first; saying no keeps both.
    page.once("dialog", lambda d: d.dismiss())
    page.locator("[data-testid='recovery-restore-btn']").click()
    expect(page.locator("#tb-holder")).to_have_value("Trabajo Nuevo")
    assert saved_holder(page) == "Borrador Antiguo"

    # Discarding the draft saves the new work straight away.
    page.locator("[data-testid='recovery-toast-dismiss']").click()
    expect(toast).to_have_count(0)
    assert saved_holder(page) == "Trabajo Nuevo"


def test_a_new_analysis_is_shown_and_the_earlier_draft_can_still_be_restored(page, unifilar_url):  # noqa: F811
    fresh = "[IGA:25A:2P] -> [RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1"
    open_page(page, unifilar_url, code=fresh, handoff_ts="2000", draft=draft())
    rows = page.locator("table tbody tr")
    expect(rows).to_have_count(1)
    expect(page.locator("[data-testid='recovery-toast']")).to_contain_text("acabas de analizar")

    page.locator("[data-testid='recovery-restore-btn']").click()
    expect(rows).to_have_count(3)
    expect(page.locator("#tb-holder")).to_have_value("Borrador Antiguo")

    # The choice sticks: on reload the same analysis no longer counts as new.
    page.reload()
    expect(page.locator("[data-testid='recovery-toast']")).to_contain_text("Hay un proyecto guardado")


def test_dragged_labels_stay_with_their_circuit(page, unifilar_url):  # noqa: F811
    open_page(page, unifilar_url, draft=draft(nodeOffsets={
        "pia-node-3-0": {"x": 33, "y": 0}, "rcd-node-1-0": {"x": 11, "y": 0},
    }))
    page.locator("[data-testid='recovery-restore-btn']").click()

    def offsets():
        return page.locator("[data-testid^='draggable-pia-']").evaluate_all(
            "els => els.map(e => Number(e.dataset.offsetX))")

    assert offsets() == [0, 33, 0]
    editor = page.locator(".editor-textarea")
    editor.fill("// nota del instalador\n" + BOARD)
    assert offsets() == [0, 33, 0]
    page.locator("[data-testid='move-circuit-1']").select_option("0")
    assert offsets() == [33, 0, 0]
    page.locator("[data-testid='split-circuit-0']").click()
    assert offsets() == [33, 0, 0, 0]
    page.locator("[data-testid='delete-circuit-0']").click()
    assert offsets() == [0, 0, 0]
    expect(page.locator("[data-testid='draggable-rcd-0']")).to_have_attribute("data-offset-x", "11")


def test_voltage_drop_limits(page, unifilar_url):  # noqa: F811
    open_page(page, unifilar_url, code=BOARD)
    panel = page.locator("[data-testid='rebt-compliance-panel']")
    for location, limit in [("cpm", "1.5%"), ("parcial", "0.5%"), ("centralizado", "1.0%")]:
        page.locator("#di-meter-select").select_option(location)
        expect(panel).to_contain_text(f"/ {limit}")

    # About 4% on sockets (C2) and lighting (C1): both fail in a dwelling, only lighting elsewhere.
    page.locator("table tbody tr").nth(0).locator("input").nth(5).fill("33")
    page.locator("table tbody tr").nth(1).locator("input").nth(5).fill("37")
    expect(panel).to_contain_text("Circuito C1 con c.d.t.")
    expect(panel).to_contain_text("Circuito C2 con c.d.t.")
    page.locator("#installation-use-select").select_option("otros")
    expect(panel).to_contain_text("Circuito C1 con c.d.t.")
    expect(panel).not_to_contain_text("Circuito C2 con c.d.t.")

    page.locator("[data-testid='template-local_comercial']").click()
    expect(page.locator("#installation-use-select")).to_have_value("otros")
    page.locator("[data-testid='template-vivienda_basica']").click()
    expect(page.locator("#installation-use-select")).to_have_value("vivienda")


def test_an_aluminium_service_cable_does_not_change_the_circuits(page, unifilar_url):  # noqa: F811
    open_page(page, unifilar_url, code=BOARD)
    drop = page.locator("[data-testid='circuit-vdrop']").first
    before = drop.inner_text()
    page.locator("#di-material-select").select_option("Al")
    expect(drop).to_have_text(before)
    expect(page.locator("svg[role='img']")).to_contain_text("2.5mm²Cu")


def test_cable_too_thin_for_its_breaker_is_reported(page, unifilar_url):  # noqa: F811
    open_page(page, unifilar_url, code=BOARD)
    panel = page.locator("[data-testid='rebt-compliance-panel']")
    expect(panel).not_to_contain_text("ITC-BT-22")
    page.locator("table tbody tr").nth(2).locator("input").nth(3).fill("1.5")
    expect(panel).to_contain_text("ITC-BT-22: Circuito C3: el PIA de 25 A supera")


def test_missing_differential_protection_is_reported(page, unifilar_url):  # noqa: F811
    panel = page.locator("[data-testid='rebt-compliance-panel']")
    open_page(page, unifilar_url, code="[IGA:40A:2P]\n[PIA:10A:1.5mm] -> C1\n[RCD:40A:30mA:2P]\n[PIA:16A:2.5mm] -> C2")
    expect(panel).to_contain_text("Escritos antes del primer diferencial: C1.")
    open_page(page, unifilar_url, code="[IGA:40A:2P]\n[PIA:10A:1.5mm] -> C1")
    expect(panel).to_contain_text("No hay ningún diferencial escrito")


def test_templates_raise_no_new_warnings(page, unifilar_url):  # noqa: F811
    open_page(page, unifilar_url, code=BOARD)
    panel = page.locator("[data-testid='rebt-compliance-panel']")
    for tpl in ["vivienda_basica", "vivienda_elevada", "vivienda_fv", "vivienda_ve",
                "local_comercial", "trifasica_industrial"]:
        page.locator(f"[data-testid='template-{tpl}']").click()
        for text in ["ITC-BT-22", "ITC-BT-24", "ITC-BT-19:"]:
            expect(panel).not_to_contain_text(text)


def test_small_print_is_announced_only_on_wide_boards(page, unifilar_url):  # noqa: F811
    note = page.locator("[data-testid='print-size-note']")
    circuits = "\n".join("[PIA:16A:2.5mm:T20] -> C2" for _ in range(8))
    open_page(page, unifilar_url, code="[IGA:40A:2P]\n[RCD:40A:30mA:2P]\n" + circuits)
    expect(note).to_have_count(0)
    page.locator("[data-testid='add-circuit-btn']").click()
    expect(note).to_contain_text("Con 9 circuitos")
    page.emulate_media(media="print")
    expect(note).to_be_hidden()
