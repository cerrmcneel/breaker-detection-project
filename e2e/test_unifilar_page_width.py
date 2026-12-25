"""The unifilar page fits the window: only the circuit table scrolls sideways."""
import pytest
from test_unifilar_audit_fixes import draft, open_page
from test_unifilar_language import unifilar_url  # noqa: F401  (pytest fixture)

WIDTHS = [320, 375, 768, 1024, 1101, 1440]
LONG_BOARD = "\n".join(
    ["[IGA:40A:2P] -> [SPD]", "[RCD:40A:30mA:2P]"]
    + [f"[PIA:16A:2.5mm:T20] -> C{n}" for n in (1, 2, 3, 4, 5)]
    + ["[RCD:40A:30mA:2P]"]
    + [f"[PIA:16A:2.5mm:T20] -> C{n}" for n in (6, 7, 9, 10)]
)


def page_overflow(page):
    return page.evaluate(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth"
    )


def open_long_board(page, url, width):
    # A pending draft shows the restore banner, the widest optional block.
    open_page(page, url, code=LONG_BOARD, handoff_ts="5", draft=draft())
    page.set_viewport_size({"width": width, "height": 900})


@pytest.mark.parametrize("width", WIDTHS)
def test_page_does_not_scroll_sideways(page, unifilar_url, width):  # noqa: F811
    open_long_board(page, unifilar_url, width)
    page.evaluate("document.querySelectorAll('details').forEach((el) => { el.open = true; })")
    assert page_overflow(page) <= 0


@pytest.mark.parametrize("width", WIDTHS)
def test_help_bubbles_stay_on_screen(page, unifilar_url, width):  # noqa: F811
    open_long_board(page, unifilar_url, width)
    buttons = page.locator(".rebt-tooltip-btn")
    assert buttons.count() > 0
    for button in buttons.all():
        button.click()
        box = page.locator(".rebt-tooltip-popover").bounding_box()
        assert box["x"] >= 0 and box["x"] + box["width"] <= width
        assert page_overflow(page) <= 0
        button.click()


def test_circuit_table_can_still_be_reached_on_a_phone(page, unifilar_url):  # noqa: F811
    open_long_board(page, unifilar_url, 375)
    delete = page.locator(".circuit-delete-btn").first
    delete.scroll_into_view_if_needed()
    box = delete.bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= 375


@pytest.mark.parametrize("lang", ["es", "en", "fr"])
def test_circuit_names_are_not_cut_off(page, unifilar_url, lang):  # noqa: F811
    circuits = [f"C{n}" for n in range(1, 14)] + ["FV1", "M1", "EM1", "VE1"]
    board = "\n".join(
        ["[IGA:40A:2P] -> [SPD]", "[RCD:40A:30mA:2P]"]
        + [f"[PIA:16A:2.5mm:T20] -> {name}" for name in circuits]
    )
    open_page(page, unifilar_url, code=board)
    page.locator(f"label[for='diagram-lang-{lang}']").click()
    names = page.locator("tbody tr td:nth-child(3) input[type=text]")
    assert names.count() == len(circuits)
    cut_off = [n.input_value() for n in names.all() if n.evaluate("el => el.scrollWidth > el.clientWidth")]
    assert cut_off == []
