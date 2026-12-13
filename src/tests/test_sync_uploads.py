"""sync_uploads must not put back a photo that was deleted on request."""

import sys

import cv2
import numpy as np

from src.image_hash import image_content_hash
from src.tools import sync_uploads


def _photo(seed: int) -> bytes:
    img = np.random.default_rng(seed).integers(0, 256, (64, 64, 3), dtype=np.uint8)
    return cv2.imencode(".jpg", img)[1].tobytes()


def _entry(blob, deleted=False, stored=True):
    entry = {"tracking_id": "BKR-AAAAA", "photo_stored": stored, "hash": image_content_hash(blob)}
    if deleted:
        entry["deleted_on_request"] = "2026-12-13T00:00:00+00:00"
    return entry


def test_deleted_fingerprints_ignores_photos_that_are_still_wanted():
    gone, shared, never_stored = _photo(1), _photo(2), _photo(3)
    entries = [
        _entry(gone, deleted=True),
        _entry(shared, deleted=True),
        _entry(shared),
        _entry(never_stored, deleted=True, stored=False),
    ]

    assert list(sync_uploads.deleted_fingerprints(entries)) == [image_content_hash(gone)]


def test_push_leaves_out_a_deleted_photo_and_its_label(tmp_path, monkeypatch, capsys):
    gone, fresh = _photo(4), _photo(5)
    (tmp_path / "gone.jpg").write_bytes(gone)
    (tmp_path / "gone.txt").write_text("0 0.5 0.5 0.1 0.1\n")
    (tmp_path / "fresh.jpg").write_bytes(fresh)

    pushed = []
    monkeypatch.setattr(sync_uploads, "LOCAL_DIR", str(tmp_path))
    monkeypatch.setattr(sync_uploads, "remote_inventory", dict)
    monkeypatch.setattr(sync_uploads, "remote_upload_log", lambda: [_entry(gone, deleted=True)])
    monkeypatch.setattr(sync_uploads, "remote_dir_is_writable", lambda: True)
    monkeypatch.setattr(sync_uploads, "push", lambda names, via_container=None: pushed.extend(names))
    monkeypatch.setattr(sys, "argv", ["sync_uploads", "--push-only"])

    assert sync_uploads.main() == 0
    assert pushed == ["fresh.jpg"]
    assert "--fingerprint " + image_content_hash(gone) in capsys.readouterr().out
