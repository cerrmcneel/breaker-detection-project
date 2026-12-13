"""From detected breakers to the unifilar drawing: grouping, ratings, lengths, print."""
import re

from playwright.sync_api import expect
from test_unifilar_language import unifilar_url  # noqa: F401  (pytest fixture)


def part(cls, x, rail, **extra):
    """A detection as analysis.html holds it: box is [x1, y1, x2, y2]."""
    top = 100 if rail == 1 else 400
    return {"class": cls, "box": [x, top, x + 50, top + 150], "ocr_text": "", **extra}


# Two rails, two differentials. Deliberately not listed in board order.
TWO_RAIL_BOARD = [
    part("MCB", 100, 2, ocr_text="C20"),
    part("MCB", 420, 1, ocr_text="C10"),
    part("RCD", 200, 1, amperage="40"),
    part("MAINBREAKER", 40, 1, ocr_text="Resi9 C32 6000"),
    part("MCB", 300, 1, ocr_text="C25"),
    part("RCD", 30, 2, amperage="40"),
    part("MCB", 360, 1, ocr_text="C16"),
    part("OVERSURGE", 100, 1),
    part("MCB", 160, 2, ocr_text="C16"),
]


def shorthand_from_analysis(page, unifilar_url, detections):  # noqa: F811
    page.goto(unifilar_url + "/analysis.html")
    return page.evaluate(
        "(detected) => { components = detected; return serializeToShorthand(); }", detections
    )


def open_with_code(page, unifilar_url, code):  # noqa: F811
    page.goto(unifilar_url + "/analysis.html")
    page.evaluate(
        "(code) => { localStorage.setItem('breakerLang', 'es');"
        " localStorage.setItem('panelsafe_unifilar_code', code); }",
        code,
    )
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(unifilar_url + "/unifilar/")
    page.wait_for_selector("svg[role='img']")


def circuit_lines(code):
    return [line for line in code.splitlines() if line.startswith("[")]


def test_breakers_follow_the_rails_and_hang_from_their_own_differential(page, unifilar_url):  # noqa: F811
    code = shorthand_from_analysis(page, unifilar_url, TWO_RAIL_BOARD)

    assert circuit_lines(code) == [
        "[IGA:32A:2P] -> [SPD]",
        "[RCD:40A:30mA:2P]",
        "[PIA:25A:6mm:T25] -> C3 (Cocina y Horno)",
        "[PIA:16A:2.5mm:T20] -> C2 (Tomas de Corriente)",
        "[PIA:10A:1.5mm:T18] -> C1 (Alumbrado)",
        "[RCD:40A:30mA:2P]",
        "[PIA:20A:4mm:T20] -> C4 (Lavadora / Termo)",
        "[PIA:16A:2.5mm:T20] -> C5 (Baños y Cocina)",
    ]
    assert "REVISAR" not in code

    open_with_code(page, unifilar_url, code)
    drawing = page.locator("svg[role='img']")
    for expected in ["ID 1", "ID 2", "32A / 2P", "(2x10) mm² Cu", "RZ1-K (AS)", "Baño y cocina"]:
        expect(drawing).to_contain_text(expected)
    expect(page.locator("table tbody tr")).to_have_count(5)


def test_what_the_photo_does_not_show_is_marked_and_not_guessed(page, unifilar_url):  # noqa: F811
    code = shorthand_from_analysis(page, unifilar_url, [part("MCB", 100, 1, ocr_text="C40")])

    assert "// REVISAR: IGA no detectado" in code
    assert "// REVISAR: diferencial no detectado" in code
    assert "[PIA:40A] -> C_Circuit_1" in circuit_lines(code)

    open_with_code(page, unifilar_url, code)
    drawing = page.locator("svg[role='img']")
    expect(drawing).to_contain_text("(2x?)+TTx?mm²Cu")
    expect(drawing).to_contain_text("Circuito C1")
    expect(drawing).not_to_contain_text("Tomas de uso general")


def test_a_differential_without_circuits_is_reported(page, unifilar_url):  # noqa: F811
    open_with_code(
        page,
        unifilar_url,
        "[IGA:40A:2P] -> [RCD:40A:30mA:2P]\n[PIA:16A] -> C2\n[RCD:40A:30mA:2P] -> secundario",
    )
    expect(page.get_by_role("status")).to_contain_text("Diferenciales sin circuitos, no dibujados: 1")


def test_circuit_length_can_be_changed(page, unifilar_url):  # noqa: F811
    open_with_code(page, unifilar_url, "[IGA:40A:2P] -> [RCD:40A:30mA:2P]\n[PIA:16A] -> C2")

    page.locator("table tbody tr").first.locator("input").nth(5).fill("22")

    expect(page.locator("svg[role='img']")).to_contain_text("22 m")


def test_print_is_the_drawing_alone_on_one_sheet(page, unifilar_url):  # noqa: F811
    open_with_code(page, unifilar_url, shorthand_from_analysis(page, unifilar_url, TWO_RAIL_BOARD))

    page.emulate_media(media="print")
    expect(page.locator(".disclaimer-banner")).to_be_hidden()
    for table in page.locator(".diagram-editor-table").all():
        expect(table).to_be_hidden()
    pdf = page.pdf(prefer_css_page_size=True)

    assert len(re.findall(rb"/Type\s*/Page[^s]", pdf)) == 1
