"""End-to-end Playwright tests for Phase 0 Unifilar submission deliverables."""
import re

from playwright.sync_api import expect
from test_unifilar_language import unifilar_url  # noqa: F401  (pytest fixture)


def open_unifilar_page(page, unifilar_url, query="", code=None):  # noqa: F811
    shorthand = code or "\n".join([
        "[IGA:32A:2P] -> [SPD]",
        "[RCD:40A:30mA:2P]",
        "[PIA:10A:1.5mm:T18] -> C1",
        "[PIA:16A:2.5mm:T20] -> C2",
    ])
    page.goto(unifilar_url + "/analysis.html")
    page.evaluate(
        "([lang, c]) => { localStorage.setItem('breakerLang', lang);"
        " localStorage.setItem('panelsafe_unifilar_code', c); }",
        ["es", shorthand],
    )
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{unifilar_url}/unifilar/{query}")
    page.wait_for_selector("svg[role='img']")


def test_public_metadata_blank_by_default_and_partner_prefills(page, unifilar_url):  # noqa: F811
    open_unifilar_page(page, unifilar_url)
    expect(page.locator("#reg_number")).to_have_value("")
    expect(page.locator("#installer_company")).to_have_value("")

    open_unifilar_page(page, unifilar_url, query="?partner=electromarjal")
    expect(page.locator("#reg_number")).to_have_value("10-B-D00-12059653")
    expect(page.locator("#installer_company")).to_have_value("Marjal Instalaciones Eléctricas")


def test_svg_cajetin_and_legend_reflect_live_edits(page, unifilar_url):  # noqa: F811
    open_unifilar_page(page, unifilar_url)
    page.locator("#tb-holder").fill("Lucía Ejemplo Prueba")
    page.locator("#tb-cups").fill("ES0021000012345678AB")
    page.locator("#installer_company").fill("Instalaciones Levante S.L.")

    cajetin = page.locator("[data-testid='svg-title-block']")
    expect(cajetin).to_contain_text("Lucía Ejemplo Prueba")
    expect(cajetin).to_contain_text("ES0021000012345678AB")
    expect(cajetin).to_contain_text("Instalaciones Levante S.L.")
    expect(cajetin).to_contain_text("7.36 kW")
    legend = page.locator("[data-testid='svg-legend']")
    expect(legend).to_contain_text("LEYENDA")
    for item in ["Fusible (CGP)", "Contador (kWh)", "Carga Iluminación", "Carga Fuerza / Tomas"]:
        expect(legend).to_contain_text(item)


def test_live_rebt_calculations_and_warnings(page, unifilar_url):  # noqa: F811
    many_circuits = "\n".join([
        "[IGA:40A:2P] -> [SPD]",
        "[RCD:40A:30mA:2P]",
        "[PIA:10A:1.5mm:T18] -> C1",
        "[PIA:16A:2.5mm:T20] -> C2",
        "[PIA:25A:6mm:T25] -> C3",
        "[PIA:20A:4mm:T20] -> C4",
        "[PIA:16A:2.5mm:T20] -> C5",
        "[PIA:16A:2.5mm:T20] -> C2_Aux_2",
    ])
    open_unifilar_page(page, unifilar_url, code=many_circuits)

    panel = page.locator("[data-testid='rebt-compliance-panel']")
    expect(panel).to_contain_text("9.20 kW")
    expect(panel).to_contain_text("ITC-BT-25")

    # Long D.I. triggers ITC-BT-15 voltage drop warning
    page.locator("#di-length-input").fill("35")
    expect(panel).to_contain_text("ITC-BT-15")

    # Long branch circuit triggers per-row >3% warning & ITC-BT-19 aviso
    page.locator("table tbody tr").first.locator("input").nth(5).fill("60")
    expect(page.locator("[data-testid='circuit-vdrop']").first).to_contain_text("!")
    expect(panel).to_contain_text("ITC-BT-19")


def test_svg_download_and_single_page_print_preserved(page, unifilar_url):  # noqa: F811
    open_unifilar_page(page, unifilar_url)

    with page.expect_download() as download_info:
        page.locator("[data-testid='download-svg-btn']").click()
    download = download_info.value
    assert download.suggested_filename.endswith(".svg")
    svg_content = download.path().read_text(encoding="utf-8")
    assert "<svg" in svg_content and "ESQUEMA UNIFILAR" in svg_content

    page.emulate_media(media="print")
    expect(page.locator("[data-testid='rebt-compliance-panel']")).to_be_hidden()
    pdf = page.pdf(prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page[^s]", pdf)) == 1
