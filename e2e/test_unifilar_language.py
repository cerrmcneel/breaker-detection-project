"""End-to-end Playwright tests for Unifilar diagram output language decoupling."""
import functools
import http.server
import pathlib
import threading

import pytest

WORKTREE_ROOT = pathlib.Path(__file__).resolve().parent.parent
FRONTEND_DIR = WORKTREE_ROOT / "app" / "frontend"
UNIFILAR_DIST_DIR = WORKTREE_ROOT / "panel-safe-unifilar" / "dist"

SAMPLE_SHORTHAND = "\n".join([
    "// PanelSafe Shorthand Code - Esquema Unifilar",
    "// Formato: [TIPO:RATING:CABLE:TUBO] -> Destino",
    "",
    "[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]",
    "",
    "// Circuitos de protección individual (REBT)",
    "[PIA:16A:2.5mm:T20] -> C2 (Tomas de Corriente)",
    "[PIA:25A:6mm:T25] -> C3 (Cocina y Horno)",
    "[PIA:16A:2.5mm:T20] -> C2_Aux_2",
    "[PIA:10A:1.5mm:T18] -> C1 (Alumbrado)",
    "[PIA:20A:4mm:T20] -> C4 (Lavadora / Termo)",
    "[PIA:16A:2.5mm:T20] -> C2_Aux_5",
])


class _UnifilarHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean_path = path.split("?", 1)[0].split("#", 1)[0]
        if clean_path == "/unifilar" or clean_path.startswith("/unifilar/"):
            rel = clean_path[len("/unifilar"):].lstrip("/")
            candidate = UNIFILAR_DIST_DIR / rel
            if candidate.is_dir():
                candidate = candidate / "index.html"
            return str(candidate)
        return super().translate_path(path)

    def log_message(self, format, *args):  # noqa: A002
        pass


@pytest.fixture(scope="module")
def unifilar_url():
    handler = functools.partial(_UnifilarHandler, directory=str(FRONTEND_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()


def open_unifilar(page, unifilar_url, lang):
    page.add_init_script(
        f"""
        localStorage.setItem('breakerLang', {lang!r});
        localStorage.setItem('panelsafe_unifilar_code', {SAMPLE_SHORTHAND!r});
        """
    )
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(unifilar_url + "/unifilar/")
    page.wait_for_selector("svg[role='img']")


def test_english_ui_defaults_diagram_output_to_spanish(page, unifilar_url):
    open_unifilar(page, unifilar_url, "en")

    assert page.locator("html").get_attribute("lang") == "en"
    assert "Official Unifilar Diagram (UNE-EN 60617)" in page.locator(".visualizer-title").inner_text()
    assert page.locator("#diagram-lang-es").is_checked()

    svg = page.locator("svg[role='img']")
    assert svg.get_attribute("lang") == "es"
    svg_text = svg.text_content()
    for expected in [
        "CONSUMOS",
        "BAJO TUBO=",
        "Prot. Sobretensiones",
        "Tomas de uso general",
        "Cocina y horno",
        "Tomas uso gral. (2)",
        "Alumbrado",
        "Lavadora / Termo",
        "Tomas uso gral. (5)",
    ]:
        assert expected in svg_text

    assert "General Purpose Sockets" not in svg_text
    assert "Circuit C2_Aux_2" not in svg_text


def test_french_ui_defaults_diagram_output_to_spanish(page, unifilar_url):
    open_unifilar(page, unifilar_url, "fr")

    assert page.locator("html").get_attribute("lang") == "fr"
    assert "Alimentation principale / Dérivation individuelle (D.I.)" in page.content()
    assert page.locator("#diagram-lang-es").is_checked()

    svg = page.locator("svg[role='img']")
    assert svg.get_attribute("lang") == "es"
    svg_text = svg.text_content()
    assert "CONSUMOS" in svg_text
    assert "Tomas de uso general" in svg_text


def test_spanish_ui_has_no_english_main_feed_or_icc_leftovers(page, unifilar_url):
    open_unifilar(page, unifilar_url, "es")

    assert page.locator("html").get_attribute("lang") == "es"
    body_text = page.locator("body").inner_text()
    for expected in [
        "Alimentación Principal / Derivación Individual (D.I.)",
        "Conductores",
        "Tipo de Cable",
        "Tubo / Canalización (mm)",
        "ICC (CORRIENTE DE CORTOCIRCUITO)",
    ]:
        assert expected.upper() in body_text.upper()

    assert "MAIN FEED / SERVICE ENTRANCE" not in body_text
    assert "SHORT-CIRCUIT CURRENT" not in body_text.upper()


def test_switching_diagram_output_language_and_preserving_manual_edits(page, unifilar_url):
    open_unifilar(page, unifilar_url, "en")

    # Switch diagram output to English
    page.locator("label[for='diagram-lang-en']").click()
    svg = page.locator("svg[role='img']")
    assert svg.get_attribute("lang") == "en"
    en_text = svg.text_content()
    for expected in [
        "LOAD / CIRCUIT",
        "IN CONDUIT=",
        "Surge Protection",
        "MCB",
        "General Purpose Sockets",
        "Kitchen & Oven",
        "General Sockets (2)",
    ]:
        assert expected in en_text

    # Manually edit the first row's usage input
    first_usage_input = page.locator("table tbody tr").first.locator("input[type='text']").first
    first_usage_input.fill("Custom Pool Pump")
    assert "Custom Pool Pump" in svg.text_content()

    # Switch to French: auto-suggested rows translate, manual edit stays intact
    page.locator("label[for='diagram-lang-fr']").click()
    assert svg.get_attribute("lang") == "fr"
    fr_text = svg.text_content()
    assert "CIRCUITS / USAGES" in fr_text
    assert "SOUS CONDUIT=" in fr_text
    assert "Parafoudre" in fr_text
    assert "Cuisine et four" in fr_text
    assert "Custom Pool Pump" in fr_text

    # Switch back to Spanish: manual edit still preserved
    page.locator("label[for='diagram-lang-es']").click()
    assert svg.get_attribute("lang") == "es"
    es_text = svg.text_content()
    assert "CONSUMOS" in es_text
    assert "Cocina y horno" in es_text
    assert "Custom Pool Pump" in es_text
