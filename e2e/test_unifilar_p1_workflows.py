"""End-to-end Playwright tests for Phase 1 Unifilar workflows (T22)."""
import re

from playwright.sync_api import expect
from test_unifilar_language import unifilar_url  # noqa: F401  (pytest fixture)


def open_unifilar_p1(page, unifilar_url, lang="es", code=None):  # noqa: F811
    shorthand = code or "\n".join([
        "[IGA:40A:2P] -> [SPD]",
        "[RCD:40A:30mA:2P:A]",
        "[PIA:10A:1.5mm:T18:15m] -> C1",
        "[PIA:16A:2.5mm:T20:20m] -> C2",
        "[PIA:25A:6mm:T25:15m] -> C3",
    ])
    page.goto(unifilar_url + "/analysis.html")
    page.evaluate(
        "([l, c]) => { localStorage.setItem('breakerLang', l);"
        " localStorage.setItem('panelsafe_unifilar_code', c); }",
        [lang, shorthand],
    )
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{unifilar_url}/unifilar/")
    page.wait_for_selector("svg[role='img']")


def test_starter_templates_populate_circuits_and_solar_pv_under_10kw(page, unifilar_url):  # noqa: F811
    open_unifilar_p1(page, unifilar_url)

    expected_presets = [
        ("vivienda_basica", 5),
        ("vivienda_elevada", 8),
        ("vivienda_fv", 8),
        ("vivienda_ve", 8),
        ("local_comercial", 7),
        ("trifasica_industrial", 8),
    ]

    for tpl_id, expected_count in expected_presets:
        page.locator(f"[data-testid='template-{tpl_id}']").click()
        rows = page.locator("table tbody tr")
        expect(rows).to_have_count(expected_count)
        # Hard contract: exact 6 <input> elements per editable circuit row
        expect(rows.first.locator("input")).to_have_count(6)

    # Verify Vivienda + FV (<10 kW) solar branch & bidirectional meter (RD 244/2019)
    page.locator("[data-testid='template-vivienda_fv']").click()
    expect(page.locator("table tbody tr")).to_have_count(8)

    fv_branch = page.locator("[data-testid='svg-fv-branch']")
    expect(fv_branch).to_be_visible()
    expect(fv_branch).to_contain_text("AUTOCONSUMO")
    expect(fv_branch).to_contain_text("Fotovoltaico")
    expect(fv_branch).to_contain_text("5kW")
    expect(fv_branch).to_contain_text("FV1")
    expect(page.locator("[data-testid='svg-fv-icon']")).to_have_attribute("data-shape", "pv")

    bidir = page.locator("[data-testid='svg-fv-bidirectional']")
    expect(bidir).to_be_visible()
    expect(bidir).to_contain_text("Bidireccional (FV)")
    expect(bidir).to_contain_text("RD 244/2019")


def test_iec_load_icons_and_trilingual_fv_catalog(page, unifilar_url):  # noqa: F811
    open_unifilar_p1(page, unifilar_url)

    # Vivienda + FV has lighting (C1), socket (C2..C5), motor (C9 AC), and pv (FV1..FV3, Bidireccional)
    page.locator("[data-testid='template-vivienda_fv']").click()
    expect(page.locator("svg [data-shape='lighting']").first).to_be_visible()
    expect(page.locator("svg [data-shape='socket']").first).to_be_visible()
    expect(page.locator("svg [data-shape='motor']").first).to_be_visible()
    expect(page.locator("svg [data-shape='pv']").first).to_be_visible()

    # Vivienda + VE has ev (VE1, VE2)
    page.locator("[data-testid='template-vivienda_ve']").click()
    expect(page.locator("svg [data-shape='ev']").first).to_be_visible()

    # Trifásica Industrial has motor (M1 / Compresor / C8) and FV1 branch
    page.locator("[data-testid='template-trifasica_industrial']").click()
    expect(page.locator("svg [data-shape='motor']").first).to_be_visible()
    svg = page.locator("svg[role='img']")
    expect(svg).to_contain_text("AUTOCONSUMO")
    expect(svg).to_contain_text("Motor")

    # Switch diagram output language to English and French
    page.locator("label[for='diagram-lang-en']").click()
    expect(svg).to_contain_text("AUTOCONSUMPTION")
    expect(svg).to_contain_text("Photovoltaic")
    expect(svg).to_contain_text("Bidirectional (PV)")

    page.locator("label[for='diagram-lang-fr']").click()
    expect(svg).to_contain_text("AUTOCONSOMMATION")
    expect(svg).to_contain_text("Photovoltaïque")
    expect(svg).to_contain_text("Moteur")


def test_no_syntax_circuit_controls_add_move_split_delete(page, unifilar_url):  # noqa: F811
    open_unifilar_p1(page, unifilar_url)
    rows = page.locator("table tbody tr")
    expect(rows).to_have_count(3)
    expect(rows.first.locator("input")).to_have_count(6)

    # Add EM1 via dropdown + button
    page.locator("[data-testid='add-circuit-type-select']").select_option("EM1")
    page.locator("[data-testid='add-circuit-btn']").click()
    expect(rows).to_have_count(4)
    expect(rows.nth(3).locator("input").first).to_have_value("Alumbrado de emergencia")
    expect(page.locator("[data-testid='iec-load-icon-3']")).to_have_attribute("data-shape", "emergency")

    # Edit row 0 (C1) values before moving to verify typed values persist
    rows.nth(0).locator("input").nth(0).fill("Salón LED")
    rows.nth(0).locator("input").nth(1).fill("1800")

    # Move row 0 (C1) to position 3 (index 2)
    page.locator("[data-testid='move-circuit-0']").select_option("2")
    expect(rows.nth(0)).to_contain_text("C2")
    expect(rows.nth(1)).to_contain_text("C3")
    expect(rows.nth(2)).to_contain_text("C1")
    expect(rows.nth(2).locator("input").nth(0)).to_have_value("Salón LED")
    expect(rows.nth(2).locator("input").nth(1)).to_have_value("1800")

    # Split row 0 (C2, length 20m -> two rows preserving 20m for voltage drop safety)
    page.locator("[data-testid='split-circuit-0']").click()
    expect(rows).to_have_count(5)
    expect(rows.nth(0).locator("input").nth(5)).to_have_value("20")
    expect(rows.nth(1).locator("input").nth(5)).to_have_value("20")
    expect(rows.nth(1)).to_contain_text("C2_Aux_2")
    expect(rows.nth(3).locator("input").nth(0)).to_have_value("Salón LED")

    # Delete last row (EM1)
    page.locator("[data-testid='delete-circuit-4']").click()
    expect(rows).to_have_count(4)
    expect(rows.first.locator("input")).to_have_count(6)
    expect(rows.nth(3).locator("input").nth(0)).to_have_value("Salón LED")


def test_collapsible_mtd_schedule_export_and_single_page_print(page, unifilar_url):  # noqa: F811
    open_unifilar_p1(page, unifilar_url)
    page.locator("[data-testid='template-vivienda_basica']").click()

    details = page.locator("[data-testid='mtd-schedule-details']")
    # Must be collapsed by default
    expect(details).not_to_have_attribute("open", "")
    # While collapsed, only the 5 editable circuit rows exist in table tbody tr
    expect(page.locator("table tbody tr")).to_have_count(5)

    # Expand MTD schedule
    page.locator("[data-testid='mtd-schedule-summary']").click()
    expect(details).to_have_attribute("open", "")
    mtd_table = page.locator("[data-testid='mtd-schedule-table']")
    expect(mtd_table).to_be_visible()
    for col in ["Circuito", "Tipo", "Potencia", "Sección", "Tubo", "Longitud", "IΔn", "Uso"]:
        expect(mtd_table).to_contain_text(col)
    expect(mtd_table).to_contain_text("ID 1")
    expect(mtd_table).to_contain_text("ID 2")

    # Download CSV with UTF-8 BOM, semicolons for Spanish Excel, and RCD column
    with page.expect_download() as download_info:
        page.locator("[data-testid='mtd-download-csv-btn']").click()
    download = download_info.value
    assert download.suggested_filename == "tabla_circuitos_mtd.csv"
    raw_bytes = download.path().read_bytes()
    assert raw_bytes.startswith(b"\xef\xbb\xbf")
    csv_text = raw_bytes.decode("utf-8-sig")
    assert "Diferencial;Circuito;Tipo;Potencia;Sección;Tubo;Longitud;IΔn;Uso" in csv_text
    assert "ID 1" in csv_text
    assert "ID 2" in csv_text
    assert "Alumbrado" in csv_text

    # Copy TSV button triggers copied confirmation
    page.locator("[data-testid='mtd-copy-tsv-btn']").click()
    expect(page.locator("[data-testid='mtd-copy-tsv-btn']")).to_contain_text("✓")

    # Print stays 1 A4 landscape page and hides MTD details even when expanded
    page.emulate_media(media="print")
    expect(details).to_be_hidden()
    pdf = page.pdf(prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page[^s]", pdf)) == 1
