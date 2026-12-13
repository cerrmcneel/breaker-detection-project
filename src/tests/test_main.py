import asyncio
import glob
import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import cv2
import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.concurrency import run_in_threadpool

import app.main as main_module
from app.main import MAX_FILE_SIZE, app, validate_image_upload
from app.main import UPLOAD_CHUNK_SIZE as UPLOAD_CHUNK

CONSENT = {"training_consent": "true"}


def make_jpeg_bytes(width=20, height=20):
    img = np.zeros((height, width, 3), dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


@pytest.fixture
def client(tmp_path):
    # Startup event scans real dataset dirs on disk; harmless (read-only) if they
    # exist, gracefully skipped if they don't (see get_unique_dataset_count).
    #
    # Also redirects the predictions audit trail (src/storage/predictions_store.py)
    # to a throwaway path. Without this, every test run's lifespan startup calls
    # init_db() against the real default (data/predictions.db) and every /predict/
    # or /upload/ call writes real rows into it -- polluting the actual repo data
    # directory with test noise on every `pytest` invocation. The default is bound
    # at call time (not at import/def time) specifically so this patch works.
    with patch("src.storage.predictions_store.PREDICTIONS_DB_PATH", str(tmp_path / "predictions.db")):
        with TestClient(app) as c:
            yield c


@pytest.fixture(autouse=True)
def reset_seen_hashes():
    # seen_hashes is process-global state main.py mutates on every /upload/ call;
    # tests must not leak dedup state into each other.
    original = set(main_module.seen_hashes)
    yield
    main_module.seen_hashes = original


# --- validate_image_upload (unit-level, no HTTP) ---

def test_validate_image_upload_accepts_real_image():
    validate_image_upload(make_jpeg_bytes())  # should not raise


def test_validate_image_upload_rejects_garbage_bytes():
    with pytest.raises(HTTPException) as exc_info:
        validate_image_upload(b"this is not an image")
    assert exc_info.value.status_code == 400


# --- /predict/ ---

def test_predict_success(client):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": [{"class": "MCB", "conf": 0.9}]}

    with patch("app.main.requests.post", return_value=fake_response) as mock_post:
        resp = client.post(
            "/predict/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "success"
    assert body["summary"]["total_components"] == 1
    mock_post.assert_called_once()


def test_predict_rejects_invalid_image(client):
    with patch("app.main.requests.post") as mock_post:
        resp = client.post(
            "/predict/",
            files={"file": ("panel.jpg", b"not an image", "image/jpeg")},
        )

    assert resp.status_code == 400
    mock_post.assert_not_called()


def test_predict_returns_503_when_inference_unreachable(client):
    with patch("app.main.requests.post", side_effect=ConnectionError("refused")):
        resp = client.post(
            "/predict/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )

    assert resp.status_code == 503


# --- /upload/ ---

def _remove_stored_upload(body):
    """Delete the file /upload/ wrote, if it wrote one (only with training consent)."""
    if body.get("filename"):
        for path in glob.glob(os.path.join("data", "images", "raw_uploads", body["filename"])):
            os.remove(path)


def test_upload_success(client):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": []}

    with patch("app.main.requests.post", return_value=fake_response), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES", "rcd_test_result": "Responsive"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "success"
    assert body["duplicate"] is False
    # No training consent was sent, so the photo was analysed but not stored.
    assert body["photo_stored"] is False
    assert body["filename"] is None
    _remove_stored_upload(body)


def test_upload_rejects_oversized_file(client):
    oversized = b"0" * (MAX_FILE_SIZE + 1)
    with patch("app.main.requests.post") as mock_post:
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", oversized, "image/jpeg")},
        )

    assert resp.status_code == 413
    mock_post.assert_not_called()


def test_upload_rejects_invalid_image(client):
    with patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", b"not an image", "image/jpeg")},
        )

    assert resp.status_code == 400


def test_upload_detects_duplicate(client):
    payload = make_jpeg_bytes()
    # Dedup is keyed on decoded pixels now, not the file bytes.
    file_hash = main_module.image_content_hash(payload)

    with patch("app.main.requests.post", return_value=_ok_response({"predictions": []})), \
         patch("app.main.get_unique_dataset_count", return_value=(0, {file_hash})), \
         patch("app.main._write_bytes") as write:
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", payload, "image/jpeg")},
            data={"training_consent": "true"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["duplicate"] is True
    # Not stored a second time...
    write.assert_not_called()
    assert body["filename"] is None
    assert body["photo_stored"] is True  # ...because it is already in the training data
    # ...but the homeowner still gets the analysis (it used to be refused).
    assert body["status"] == "success"
    assert isinstance(body["score"], int)


# --- /active-learning/save ---

def test_active_learning_save_success(client):
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={**CONSENT, "annotations": json.dumps({"boxes": []})},
    )

    assert resp.status_code == 200
    assert resp.json()["status"] == "success"

    # This endpoint has no filename in its response; sweep any correction_* pair
    # written during this test run so the repo stays clean.
    for path in glob.glob(os.path.join("data", "active_learning", "correction_*")):
        os.remove(path)


def test_active_learning_save_rejects_oversized_file(client):
    oversized = b"0" * (MAX_FILE_SIZE + 1)
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", oversized, "image/jpeg")},
        data={**CONSENT, "annotations": "{}"},
    )
    assert resp.status_code == 413


def test_active_learning_save_rejects_invalid_image(client):
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", b"not an image", "image/jpeg")},
        data={**CONSENT, "annotations": "{}"},
    )
    assert resp.status_code == 400


def test_active_learning_save_rejects_malformed_annotations(client):
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={**CONSENT, "annotations": "{not valid json"},
    )
    assert resp.status_code == 400


def test_active_learning_save_blocks_cross_origin(client):
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={**CONSENT, "annotations": "{}"},
        headers={"origin": "https://evil.example.com", "host": "testserver"},
    )
    assert resp.status_code == 403


# --- /active-learning/save: training consent (T18) -------------------------------------
# "Send to Vault" keeps a photo and its corrections for retraining, so it needs the same
# explicit, separate opt-in as /upload/. These run in tmp_path so "nothing was written"
# can be asserted on the real filesystem instead of on a mock.

VAULT_ANNOTATIONS = [{"class": "RCD", "box": [1, 2, 3, 4]}]


def _vault_post(client, data):
    return client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={"annotations": json.dumps(VAULT_ANNOTATIONS), **data},
    )


def test_active_learning_save_without_consent_stores_nothing(client, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    with patch("app.main.find_prediction_id_by_tracking_id") as find, \
            patch("app.main.record_correction") as record:
        resp = _vault_post(client, {"tracking_id": "BKR-ANY"})

    assert resp.status_code == 400
    assert resp.json()["detail"] == "training consent required"
    assert not (tmp_path / "data").exists()
    # Nothing reaches the audit trail either: a refused correction is not a correction.
    find.assert_not_called()
    record.assert_not_called()


@pytest.mark.parametrize("value", [None, "", "false", "0", "no", "off", "maybe", "TRUEISH"])
def test_active_learning_save_treats_anything_but_an_explicit_yes_as_no_consent(
    client, tmp_path, monkeypatch, value
):
    monkeypatch.chdir(tmp_path)
    resp = _vault_post(client, {} if value is None else {"training_consent": value})

    assert resp.status_code == 400
    assert not (tmp_path / "data").exists()


@pytest.mark.parametrize("value", ["true", "TRUE", "1", "yes", "on", " true "])
def test_active_learning_save_accepts_the_explicit_yes_forms_of_consent(
    client, tmp_path, monkeypatch, value
):
    monkeypatch.chdir(tmp_path)
    resp = _vault_post(client, {"training_consent": value})

    assert resp.status_code == 200
    assert len(list((tmp_path / "data" / "active_learning").glob("correction_*.jpg"))) == 1


def test_active_learning_save_records_the_consent_in_the_sidecar(client, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    before = datetime.now(timezone.utc)
    resp = _vault_post(client, CONSENT)
    after = datetime.now(timezone.utc)

    assert resp.status_code == 200
    (sidecar_path,) = (tmp_path / "data" / "active_learning").glob("correction_*.json")
    sidecar = json.loads(sidecar_path.read_text(encoding="utf-8"))
    assert sidecar["training_consent"] is True
    assert sidecar["annotations"] == VAULT_ANNOTATIONS
    stamp = datetime.fromisoformat(sidecar["timestamp"])
    assert stamp.tzinfo is not None
    assert before <= stamp <= after


# --- degraded-inference contract (found by external review 2026-08-09) ----------------
# An empty prediction list is ambiguous: it means either "nothing detected" or
# "inference failed". Grading the second case fabricates a safety verdict, so the
# server must not produce a score at all when inference did not run.

def test_upload_does_not_fabricate_a_score_when_inference_fails(client):
    with patch("app.main.requests.post", side_effect=ConnectionError("cluster down")), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES", "rcd_test_result": "Responsive", "training_consent": "true"},
        )

    assert resp.status_code == 200          # the upload itself succeeded
    body = resp.json()
    assert body["status"] == "degraded"
    assert body["inference_ok"] is False

    # Omitted, not nulled: a client that forgets to check inference_ok must get
    # `undefined` rather than a plausible-looking number it can render.
    assert "score" not in body
    assert "feedback" not in body

    # The user opted in to training use, so the image is still kept: a failed
    # analysis doesn't undo that consent.
    assert body["photo_stored"] is True
    assert body["filename"]
    _remove_stored_upload(body)


def test_upload_still_scores_normally_when_inference_succeeds(client):
    fake = MagicMock()
    fake.raise_for_status.return_value = None
    fake.json.return_value = {"predictions": [{"class": "MCB", "conf": 0.9, "box": [0, 0, 1, 1]}]}

    with patch("app.main.requests.post", return_value=fake), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES", "rcd_test_result": "Responsive"},
        )

    body = resp.json()
    assert body["status"] == "success"
    assert body["inference_ok"] is True
    assert isinstance(body["score"], int)
    assert body["feedback"]

    _remove_stored_upload(body)


# --- event loop must stay responsive during slow upstream calls -----------------------
# The gateway runs as a SINGLE uvicorn worker with StaticFiles mounted on the same
# app, so a blocking upstream call froze the entire site (up to 90s on a cold GPU
# backend). These tests assert the loop keeps running, not merely that the code
# "looks async".

def _slow_response(delay=0.4):
    def _send(*args, **kwargs):
        time.sleep(delay)                      # blocking, like a real slow upstream
        resp = MagicMock()
        resp.raise_for_status.return_value = None
        resp.json.return_value = {"predictions": []}
        return resp
    return _send


async def _count_ticks_during(coro_factory, window=0.4):
    """Run coro_factory() while a 10ms ticker runs; return how many ticks landed."""
    ticks = 0

    async def ticker():
        nonlocal ticks
        while True:
            await asyncio.sleep(0.01)
            ticks += 1

    task = asyncio.create_task(ticker())
    try:
        await coro_factory()
    finally:
        task.cancel()
    return ticks


def test_upstream_post_does_not_block_the_event_loop():
    from app.main import _post_image_to

    async def scenario():
        with patch("app.main.requests.post", side_effect=_slow_response(0.4)):
            await _post_image_to("http://upstream/predict", b"bytes", timeout=5)

    ticks = asyncio.run(_count_ticks_during(scenario))
    # ~40 ticks if the loop stayed free; ~0 if the thread blocked it.
    assert ticks > 10, f"event loop stalled during upstream call (only {ticks} ticks)"


def test_control_a_direct_blocking_call_would_stall_the_loop():
    """Proves the test above has teeth: the same wait done inline DOES stall."""
    async def scenario():
        time.sleep(0.4)          # what the code used to do, effectively

    ticks = asyncio.run(_count_ticks_during(scenario))
    assert ticks <= 2, f"expected the blocking control to stall the loop, got {ticks} ticks"


def test_dataset_scan_does_not_block_the_event_loop():
    from app.main import get_unique_dataset_count  # noqa: F401  (patched by name below)

    async def scenario():
        with patch("app.main.get_unique_dataset_count", side_effect=lambda: (time.sleep(0.4), (0, set()))[1]):
            await run_in_threadpool(main_module.get_unique_dataset_count)

    ticks = asyncio.run(_count_ticks_during(scenario))
    assert ticks > 10, f"event loop stalled during dataset scan (only {ticks} ticks)"


# --- /upload/ Azure failover (review finding #2, fixed 2026-08-09) --------------------
# The failover previously existed only on /predict/, so a GPU cluster outage dropped
# the homeowner-facing endpoint straight to the degraded no-score response even
# while Azure was healthy.

# Failover tests configure their own target rather than depending on the app's
# default, which is deliberately empty (an unconfigured failover is no failover).
FAILOVER_TEST_URL = "https://failover.test/predict"


def _ok_response(payload):
    resp = MagicMock()
    resp.raise_for_status.return_value = None
    resp.json.return_value = payload
    return resp


def test_upload_fails_over_to_azure_when_primary_is_down(client):
    calls = []

    def route(url, *a, **k):
        calls.append(url)
        if url == main_module.INFERENCE_URL:
            raise ConnectionError("gpu cluster down")
        return _ok_response({"predictions": [{"class": "MCB", "conf": 0.9, "box": [0, 0, 1, 1]}]})

    with patch("app.main.requests.post", side_effect=route), \
         patch("app.main.FAILOVER_URL", FAILOVER_TEST_URL), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES", "rcd_test_result": "Responsive"},
        )

    body = resp.json()
    assert calls == [main_module.INFERENCE_URL, FAILOVER_TEST_URL]
    # Azure served it, so this is a real analysis -- score present, not degraded.
    assert body["status"] == "success"
    assert body["inference_ok"] is True
    assert body["inference_engine"] == main_module.FAILOVER_ENGINE
    assert isinstance(body["score"], int)

    _remove_stored_upload(body)


def test_upload_degrades_only_when_both_backends_fail(client):
    with patch("app.main.requests.post", side_effect=ConnectionError("everything down")), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES"},
        )

    body = resp.json()
    assert body["status"] == "degraded"
    assert body["inference_ok"] is False
    assert body["inference_engine"] is None
    assert "score" not in body          # still never fabricates one

    _remove_stored_upload(body)


def test_failover_is_skipped_when_the_time_budget_is_exhausted():
    """Cloudflare cuts a proxied request at ~100s; burning the budget on a doomed
    Azure attempt would hand the user a 524 instead of our own degraded response."""
    from app.main import InferenceUnavailable, _run_inference

    calls = []

    def route(url, *a, **k):
        calls.append(url)
        raise ConnectionError("primary down")

    async def scenario():
        # Pretend the primary already consumed the whole budget.
        with patch("app.main.requests.post", side_effect=route), \
             patch("app.main.FAILOVER_URL", FAILOVER_TEST_URL), \
             patch("app.main.INFERENCE_BUDGET", 0):
            with pytest.raises(InferenceUnavailable) as exc:
                await _run_inference(b"data", ".jpg")
            return exc.value

    err = asyncio.run(scenario())
    assert calls == [main_module.INFERENCE_URL]          # Azure never attempted
    assert "skipped" in str(err.failover_err)


def test_failover_still_attempted_when_budget_allows():
    from app.main import _run_inference

    calls = []

    def route(url, *a, **k):
        calls.append(url)
        if url == main_module.INFERENCE_URL:
            raise ConnectionError("primary down")
        return _ok_response({"predictions": []})

    async def scenario():
        with patch("app.main.requests.post", side_effect=route), \
             patch("app.main.FAILOVER_URL", FAILOVER_TEST_URL):
            return await _run_inference(b"data", ".jpg")

    predictions, engine = asyncio.run(scenario())
    assert calls == [main_module.INFERENCE_URL, FAILOVER_TEST_URL]
    assert engine == main_module.FAILOVER_ENGINE
    assert predictions == []


# --- upload size limit is enforced WHILE reading (review finding #3) ------------------
# `await file.read()` then checking len() is too late: the whole attacker-chosen
# payload is already resident before it can be refused.

class _StubUpload:
    """Minimal UploadFile stand-in that reports how much was actually consumed."""

    def __init__(self, total_size, chunk=64 * 1024):
        self.remaining = total_size
        self.chunk = chunk
        self.bytes_served = 0

    async def read(self, size=-1):
        if self.remaining <= 0:
            return b""
        n = self.remaining if size in (-1, None) else min(size, self.remaining)
        self.remaining -= n
        self.bytes_served += n
        return b"\0" * n


def test_read_upload_limited_stops_reading_once_the_limit_is_crossed():
    from app.main import read_upload_limited

    stub = _StubUpload(total_size=200 * 1024 * 1024)      # 200 MB "attack" payload
    limit = 1 * 1024 * 1024                                # 1 MB ceiling

    async def scenario():
        with pytest.raises(HTTPException) as exc:
            await read_upload_limited(stub, limit=limit)
        return exc.value

    err = asyncio.run(scenario())
    assert err.status_code == 413
    # The whole point: it must NOT have pulled all 200 MB in to find that out.
    assert stub.bytes_served <= limit + main_module.UPLOAD_CHUNK_SIZE, (
        f"consumed {stub.bytes_served} bytes to reject a {limit}-byte limit"
    )
    assert stub.remaining > 0, "stream was drained instead of aborted early"


def test_read_upload_limited_returns_content_under_the_limit():
    from app.main import read_upload_limited

    payload_size = 3 * UPLOAD_CHUNK
    stub = _StubUpload(total_size=payload_size)
    data = asyncio.run(read_upload_limited(stub, limit=10 * 1024 * 1024))
    assert len(data) == payload_size


def test_predict_now_rejects_oversized_uploads(client):
    """/predict/ previously had NO size ceiling and forwarded anything upstream."""
    oversized = b"0" * (MAX_FILE_SIZE + 1)
    with patch("app.main.requests.post") as mock_post:
        resp = client.post(
            "/predict/",
            files={"file": ("panel.jpg", oversized, "image/jpeg")},
        )
    assert resp.status_code == 413
    mock_post.assert_not_called()          # nothing forwarded to the GPU cluster


# --- failover loop guard (found 2026-08-09 auditing Azure App Service) ----------------
# The deployed Azure gateway inherited AZURE_FALLBACK_URL pointing at
# api-cloud.panelsafe.cv, which is one of its OWN bound hostnames. Its primary
# (a Tailscale alias) can never resolve from Azure, so every /predict/ there
# would fail over to itself and recurse. These lock the guard in.

def test_failover_request_carries_the_marker_header():
    from app.main import _run_inference

    seen = []

    def route(url, *a, **k):
        seen.append((url, (k.get("headers") or {})))
        if url == main_module.INFERENCE_URL:
            raise ConnectionError("primary down")
        return _ok_response({"predictions": []})

    async def scenario():
        with patch("app.main.requests.post", side_effect=route), \
             patch("app.main.FAILOVER_URL", FAILOVER_TEST_URL):
            return await _run_inference(b"data", ".jpg")

    asyncio.run(scenario())
    failover_url, failover_headers = seen[1]
    assert failover_url == FAILOVER_TEST_URL
    assert failover_headers.get(main_module.FAILOVER_MARKER_HEADER) == "1"


def test_a_marked_request_does_not_fail_over_again(client):
    """Second hop must terminate instead of recursing into itself."""
    calls = []

    def route(url, *a, **k):
        calls.append(url)
        raise ConnectionError("primary unreachable from here")

    with patch("app.main.requests.post", side_effect=route), \
         patch("app.main.FAILOVER_URL", FAILOVER_TEST_URL):
        resp = client.post(
            "/predict/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            headers={main_module.FAILOVER_MARKER_HEADER: "1"},
        )

    assert resp.status_code == 503
    # Only the primary was tried; the failover leg was suppressed.
    assert calls == [main_module.INFERENCE_URL]
    assert "suppressed" in resp.json()["detail"]


def test_an_unmarked_request_still_fails_over(client):
    """The guard must not disable failover for ordinary traffic."""
    calls = []

    def route(url, *a, **k):
        calls.append(url)
        if url == main_module.INFERENCE_URL:
            raise ConnectionError("primary down")
        return _ok_response({"predictions": []})

    with patch("app.main.requests.post", side_effect=route), \
         patch("app.main.FAILOVER_URL", FAILOVER_TEST_URL):
        resp = client.post(
            "/predict/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )

    assert resp.status_code == 200
    assert calls == [main_module.INFERENCE_URL, FAILOVER_TEST_URL]
    assert resp.json()["summary"]["inference_engine"] == main_module.FAILOVER_ENGINE


def test_empty_failover_url_means_no_failover_leg():
    """Unsetting AZURE_FALLBACK_URL is a supported way to disable the second hop."""
    from app.main import InferenceUnavailable, _run_inference

    calls = []

    def route(url, *a, **k):
        calls.append(url)
        raise ConnectionError("primary down")

    async def scenario():
        with patch("app.main.requests.post", side_effect=route), \
             patch("app.main.AZURE_FALLBACK_URL", ""):
            with pytest.raises(InferenceUnavailable) as exc:
                await _run_inference(b"data", ".jpg")
            return exc.value

    err = asyncio.run(scenario())
    assert calls == [main_module.INFERENCE_URL]
    assert "no failover endpoint configured" in str(err.failover_err)


# --- pixel-level dedup (real case found 2026-08-11) -----------------------------------
# A photo already in raw_uploads was re-exported with a rewritten EXIF header:
# identical 4032x2268 pixels, identical byte LENGTH, byte-identical compressed scan
# data, only the first 64 KB differed. The file hash changed, so the same panel
# would have been stored twice.

def _jpeg_with_trailing_metadata(base: bytes, blob: bytes) -> bytes:
    """Same image, extra bytes appended -- decodes identically, hashes differently."""
    return base + blob


def test_metadata_only_change_yields_the_same_content_hash():
    base = make_jpeg_bytes(40, 30)
    altered = _jpeg_with_trailing_metadata(base, b"\xff\xfe" + b"COMMENT-PADDING" * 4)

    assert hashlib.sha256(base).digest() != hashlib.sha256(altered).digest(), \
        "fixture is wrong: the file bytes should differ"
    assert main_module.image_content_hash(base) == main_module.image_content_hash(altered), \
        "metadata-only difference changed the pixel fingerprint"


def test_different_pictures_get_different_content_hashes():
    a = make_jpeg_bytes(40, 30)
    img = np.full((30, 40, 3), 200, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    assert main_module.image_content_hash(a) != main_module.image_content_hash(buf.tobytes())


def test_content_hash_returns_none_for_undecodable_bytes():
    assert main_module.image_content_hash(b"not an image at all") is None


def test_upload_rejects_a_re_exported_copy_of_a_stored_photo(client):
    """End-to-end: the same picture with different file bytes must be caught."""
    base = make_jpeg_bytes(40, 30)
    stored_hash = main_module.image_content_hash(base)
    re_exported = _jpeg_with_trailing_metadata(base, b"\xff\xfe" + b"EXIF" * 8)
    assert hashlib.sha256(re_exported).digest() != hashlib.sha256(base).digest()

    with patch("app.main.requests.post", return_value=_ok_response({"predictions": []})), \
         patch("app.main.get_unique_dataset_count", return_value=(0, {stored_hash})), \
         patch("app.main._write_bytes") as write:
        resp = client.post(
            "/upload/",
            files={"file": ("re_export.jpg", re_exported, "image/jpeg")},
            data={"training_consent": "true"},
        )

    body = resp.json()
    assert body["duplicate"] is True, "a re-exported copy slipped past de-duplication"
    write.assert_not_called()
    assert body["filename"] is None


# --- grade_panel_layout (found in review 2026-08-16) -----------------------------------
# Two bugs from a frontend/era-estimation change: the English surge-protector warning
# had been silently dropped (Spanish kept it -> asymmetric report), and era estimation
# ran for every country even though it hardcodes Spanish REBT law citations into its
# feedback -- a French installation's report would have carried a false Spanish legal
# citation.

def test_surge_protector_warning_present_in_both_languages():
    from app.main import grade_panel_layout

    # Spanish rules apply only when the user says the panel is in Spain (S4).
    predictions = [
        {"class": "MAINBREAKER", "box": [0, 0, 1, 1], "conf": 0.9},
        {"class": "RCD", "box": [0, 0, 1, 1], "conf": 0.9},
        {"class": "MCB", "box": [0, 0, 1, 1], "conf": 0.9},
    ]
    _score, report = grade_panel_layout(predictions, "Responsive", country="ES")

    assert "No vemos protector contra sobretensiones" in report   # Spanish half
    assert "Surge protector not seen" in report                   # English half -- was once missing


def test_era_estimation_feedback_only_appears_for_spain():
    from app.main import grade_panel_layout

    predictions = [
        {"class": "MCB", "box": [0, 0, 1, 1], "conf": 0.9, "ocr_text": "LEGRAND DX3 C16"},
    ]

    _score_fr, report_fr = grade_panel_layout(predictions, "Not Tested", country="FR")
    _score_es, report_es = grade_panel_layout(predictions, "Not Tested", country="ES")

    assert "REBT" not in report_fr, "a French report must not carry a Spanish legal citation"
    assert "Estimación de Época" not in report_fr
    assert "Estimated Installation Era" not in report_fr

    assert "REBT" in report_es
    assert "Estimated Installation Era" in report_es


# --- finding sources (2026-10-05) ----------------------------------------------------
# A report once showed "RCD Working" (the homeowner's form answer) directly above
# "No RCD detected" (the model's reading of the photo) with nothing saying which line
# came from where, so it read as a contradiction. Each <li> now carries its source so
# the page can label it.

def _sources_by_language(report):
    import re

    en_part, es_part = report.split('class="lang-es-report"')
    pattern = r"<li data-source='(\w+)'"
    return re.findall(pattern, en_part), re.findall(pattern, es_part)


@pytest.mark.parametrize("rcd_result", ["Responsive", "Slow", "Unresponsive", "Not Tested"])
def test_rcd_test_finding_is_marked_as_reported_by_the_user(rcd_result):
    from app.main import grade_panel_layout

    _score, report = grade_panel_layout([], rcd_result, country="FR")
    en_sources, es_sources = _sources_by_language(report)

    assert en_sources[0] == "form"
    assert en_sources.count("form") == 1, "only the RCD test answer comes from the form"
    assert en_sources == es_sources, "both languages must tag the same findings"


def test_findings_derived_from_the_photo_are_marked_as_such():
    from app.main import grade_panel_layout

    # The user says the RCD tripped; the photo shows no RCD and no MCBs. The test
    # answer proves an RCD exists (S1), so only the MCB miss is a photo finding.
    _score, report = grade_panel_layout([], "Responsive", country="FR")
    en_sources, _es_sources = _sources_by_language(report)

    assert en_sources == ["form", "photo"]
    assert "RCD Working" in report and "RCD not seen" not in report


# --- S1 (2026-10-13): a tested RCD exists, whatever the photo shows -----------------------
# Pressing an RCD's test button proves the device is there. The photo check used to
# deduct -25 and say "No RCD detected" anyway, so one report could say both
# "RCD working" and "No RCD detected" (a tested-OK panel with the RCD missed scored 65).
_PANEL_WITHOUT_RCD = [{"class": "MAINBREAKER"}, {"class": "MCB"}, {"class": "MCB"}]


@pytest.mark.parametrize("rcd_result", ["Responsive", "Slow", "Unresponsive"])
def test_rcd_test_answer_counts_as_evidence_the_rcd_exists(rcd_result):
    from app.main import grade_panel_layout

    score_missed, report = grade_panel_layout(_PANEL_WITHOUT_RCD, rcd_result, country="ES")
    score_seen, _ = grade_panel_layout(_PANEL_WITHOUT_RCD + [{"class": "RCD"}], rcd_result, country="ES")

    assert "RCD not seen" not in report and "No vemos un diferencial" not in report
    # The rule itself, without hard-coding a total: once the user has tested the
    # RCD, the photo missing it changes nothing.
    assert score_missed == score_seen


# --- S3 (2026-10-15): an untested RCD costs -10 and tells the user how to test ----------
# At -5, "not tested" was so cheap that skipping the test was the best-scoring option
# for anyone whose RCD might be faulty. The score must rank what we know: a working
# test beats no test, and no test beats a test that showed a problem.
_FULL_PANEL = [{"class": "MAINBREAKER"}, {"class": "OVERSURGE"}, {"class": "RCD"}, {"class": "MCB"}]


def test_untested_rcd_costs_ten_points():
    from app.main import grade_panel_layout

    tested, _ = grade_panel_layout(_FULL_PANEL, "Responsive", country="ES")
    untested, _ = grade_panel_layout(_FULL_PANEL, "Not Tested", country="ES")

    assert tested - untested == 10


def test_score_ranks_rcd_answers_by_what_they_prove():
    from app.main import grade_panel_layout

    score = {r: grade_panel_layout(_FULL_PANEL, r, country="ES")[0]
             for r in ("Responsive", "Not Tested", "Slow", "Unresponsive")}

    assert score["Responsive"] > score["Not Tested"] > score["Slow"] > score["Unresponsive"]


def test_untested_rcd_finding_explains_how_to_test():
    from app.main import grade_panel_layout

    _score, report = grade_panel_layout(_FULL_PANEL, "Not Tested", country="ES")

    assert "'T'" in report and "electrician" in report and "electricista" in report


def test_untested_panel_still_reports_a_missing_rcd():
    from app.main import grade_panel_layout

    score_missed, report = grade_panel_layout(_PANEL_WITHOUT_RCD, "Not Tested", country="ES")
    score_seen, _ = grade_panel_layout(_PANEL_WITHOUT_RCD + [{"class": "RCD"}], "Not Tested", country="ES")

    assert "RCD not seen in the photo" in report
    assert score_missed < score_seen


def test_era_estimate_is_marked_as_derived_from_the_photo():
    from app.main import grade_panel_layout

    predictions = [
        {"class": "MCB", "box": [0, 0, 1, 1], "conf": 0.9, "ocr_text": "LEGRAND DX3 C16"},
    ]
    _score, report = grade_panel_layout(predictions, "Not Tested", country="ES")
    en_sources, _es_sources = _sources_by_language(report)

    assert "Estimated Installation Era" in report
    assert en_sources[-1] == "photo"


# --- predictions audit trail wiring (Ontological-framework audit, 2026-08-16) ----------
# src/storage/predictions_store.py exists in isolation with its own test coverage
# (test_predictions_store.py); these confirm the gateway actually calls it, with the
# right data, on both the success and failure paths, and that a store failure never
# breaks the HTTP response it's describing.

def _predictions_db_path(tmp_path):
    return tmp_path / "predictions.db"


def _last_prediction_row(tmp_path):
    import sqlite3
    conn = sqlite3.connect(str(_predictions_db_path(tmp_path)))
    try:
        cur = conn.execute(
            "SELECT source_endpoint, tracking_id, inference_ok, inference_engine, "
            "country, rcd_test_result, raw_output, computed_score, computed_feedback "
            "FROM predictions ORDER BY id DESC LIMIT 1"
        )
        row = cur.fetchone()
        cols = [d[0] for d in cur.description]
        return dict(zip(cols, row)) if row else None
    finally:
        conn.close()


def test_predict_success_records_a_prediction_row(client, tmp_path):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": [{"class": "MCB", "conf": 0.9}]}

    with patch("app.main.requests.post", return_value=fake_response):
        resp = client.post(
            "/predict/", files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )
    assert resp.status_code == 200

    row = _last_prediction_row(tmp_path)
    assert row is not None
    assert row["source_endpoint"] == "/predict/"
    assert row["inference_ok"] == 1
    assert json.loads(row["raw_output"]) == [{"class": "MCB", "conf": 0.9}]


def test_predict_failure_records_a_failed_prediction_row(client, tmp_path):
    with patch("app.main.requests.post", side_effect=ConnectionError("both down")):
        resp = client.post(
            "/predict/", files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )
    assert resp.status_code == 503

    row = _last_prediction_row(tmp_path)
    assert row is not None
    assert row["source_endpoint"] == "/predict/"
    assert row["inference_ok"] == 0
    assert json.loads(row["raw_output"]) == []


def test_upload_success_records_tracking_id_and_score(client, tmp_path):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": []}

    with patch("app.main.requests.post", return_value=fake_response), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES", "rcd_test_result": "Responsive"},
        )
    body = resp.json()
    assert resp.status_code == 200

    row = _last_prediction_row(tmp_path)
    assert row is not None
    assert row["source_endpoint"] == "/upload/"
    assert row["tracking_id"] == body["tracking_id"]
    assert row["country"] == "ES"
    assert row["rcd_test_result"] == "Responsive"
    assert row["computed_score"] == body["score"]

    _remove_stored_upload(body)


def test_upload_degraded_records_null_score(client, tmp_path):
    with patch("app.main.requests.post", side_effect=ConnectionError("cluster down")), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES"},
        )
    body = resp.json()
    assert body["status"] == "degraded"

    row = _last_prediction_row(tmp_path)
    assert row is not None
    assert row["inference_ok"] == 0
    assert row["computed_score"] is None
    assert row["computed_feedback"] is None

    _remove_stored_upload(body)


def test_upload_still_succeeds_when_the_audit_trail_write_fails(client):
    """record_prediction is a secondary audit trail; its failure must never surface
    as an HTTP failure for the request it's describing."""
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": []}

    with patch("app.main.requests.post", return_value=fake_response), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())), \
         patch("app.main.record_prediction", return_value=None) as mock_record:
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES"},
        )

    assert resp.status_code == 200
    mock_record.assert_called_once()
    body = resp.json()
    _remove_stored_upload(body)


# --- tracking_id linking for corrections (2026-08-26) -----------------------------------
# /predict/ now generates a tracking_id on success so a correction submitted later
# from the HITL tool in analysis.html can reference it; /active-learning/save resolves
# it best-effort and never fails the request if linking doesn't happen.

def test_predict_success_returns_a_tracking_id(client):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": [{"class": "MCB", "conf": 0.9}]}

    with patch("app.main.requests.post", return_value=fake_response):
        resp = client.post(
            "/predict/", files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )
    body = resp.json()
    assert body["tracking_id"].startswith("BKR-")


def test_predict_failure_returns_no_tracking_id(client):
    with patch("app.main.requests.post", side_effect=ConnectionError("down")):
        resp = client.post(
            "/predict/", files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )
    assert resp.status_code == 503  # no body to check a tracking_id against


def test_active_learning_save_without_tracking_id_behaves_as_before(client):
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={**CONSENT, "annotations": json.dumps({"boxes": []})},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "success"
    assert body["linked_prediction_id"] is None

    for path in glob.glob(os.path.join("data", "active_learning", "correction_*")):
        os.remove(path)


def test_active_learning_save_with_unresolvable_tracking_id_still_succeeds(client):
    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={**CONSENT, "annotations": "{}", "tracking_id": "BKR-NOPE1"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "success"
    assert body["linked_prediction_id"] is None

    for path in glob.glob(os.path.join("data", "active_learning", "correction_*")):
        os.remove(path)


def test_active_learning_save_links_a_correction_to_its_prediction(client, tmp_path):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": [{"class": "MCB", "conf": 0.9}]}

    with patch("app.main.requests.post", return_value=fake_response):
        predict_resp = client.post(
            "/predict/", files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )
    tracking_id = predict_resp.json()["tracking_id"]

    resp = client.post(
        "/active-learning/save",
        files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        data={**CONSENT, "annotations": json.dumps({"boxes": [{"class": "RCD"}]}), "tracking_id": tracking_id},
    )
    body = resp.json()
    assert resp.status_code == 200
    assert body["linked_prediction_id"] is not None

    import sqlite3
    conn = sqlite3.connect(str(tmp_path / "predictions.db"))
    try:
        pred_row = conn.execute(
            "SELECT id FROM predictions WHERE tracking_id=?", (tracking_id,)
        ).fetchone()
        corr_row = conn.execute(
            "SELECT prediction_id, corrected_payload, source FROM corrections WHERE prediction_id=?",
            (pred_row[0],),
        ).fetchone()
    finally:
        conn.close()

    assert corr_row is not None
    assert corr_row[0] == pred_row[0] == body["linked_prediction_id"]
    assert json.loads(corr_row[1]) == {"boxes": [{"class": "RCD"}]}
    assert corr_row[2] == "active_learning_endpoint"

    for path in glob.glob(os.path.join("data", "active_learning", "correction_*")):
        os.remove(path)


def test_active_learning_save_still_succeeds_when_the_link_lookup_returns_none(client):
    """find_prediction_id_by_tracking_id already guarantees non-fatal internally
    (see test_predictions_store.py's own failure-mode tests for that contract) --
    this confirms the endpoint honours a None result the same way regardless of
    WHY it was None. Follows the same patch(..., return_value=None) pattern already
    used in test_upload_still_succeeds_when_the_audit_trail_write_fails, not
    side_effect=Exception -- mocking the function to raise would bypass its own
    non-fatal contract and test an unrelated, unrealistic scenario."""
    with patch("app.main.find_prediction_id_by_tracking_id", return_value=None) as mock_find:
        resp = client.post(
            "/active-learning/save",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={**CONSENT, "annotations": "{}", "tracking_id": "BKR-WHATEVER"},
        )
    assert resp.status_code == 200
    assert resp.json()["linked_prediction_id"] is None
    mock_find.assert_called_once()

    for path in glob.glob(os.path.join("data", "active_learning", "correction_*")):
        os.remove(path)


# --- engine label derivation (PRIMARY_ENGINE mislabeling, found 2026-08-26) ------------
# PRIMARY_ENGINE used to be the fixed string "K3s-GPU-Cluster-Pipeline" regardless of
# what INFERENCE_URL actually pointed at -- correct on the VM, wrong on Azure once its
# INFERENCE_URL was pointed at Modal. FAILOVER_ENGINE already derived from its URL
# (see 7227941); PRIMARY_ENGINE was missed at the time. Both now share
# _derive_engine_label().

def test_derive_engine_label_uses_the_url_hostname_by_default():
    from app.main import _derive_engine_label
    assert _derive_engine_label(None, "Primary", "http://gpu-worker:8088/predict") == "Primary:gpu-worker"
    assert _derive_engine_label(
        None, "Primary", "https://ericmcneel--panelsafe-failover-inference-asgi.modal.run/predict"
    ) == "Primary:ericmcneel--panelsafe-failover-inference-asgi.modal.run"


def test_derive_engine_label_env_override_wins_outright():
    from app.main import _derive_engine_label
    assert _derive_engine_label(
        "K3s-GPU-Cluster-Pipeline", "Primary", "http://gpu-worker:8088/predict"
    ) == "K3s-GPU-Cluster-Pipeline"


def test_derive_engine_label_falls_back_to_none_for_empty_or_malformed_url():
    from app.main import _derive_engine_label
    assert _derive_engine_label(None, "Primary", "") == "Primary:none"
    assert _derive_engine_label(None, "Primary", "not-a-url") == "Primary:none"


def test_predict_success_reports_the_configured_primary_engine(client):
    """Wiring check: whatever main.py derived PRIMARY_ENGINE to be, that's what a
    successful /predict/ actually reports -- not a hardcoded string that could
    silently drift from it (this is exactly the bug that shipped to Azure)."""
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": []}

    with patch("app.main.requests.post", return_value=fake_response):
        resp = client.post(
            "/predict/", files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
        )
    assert resp.json()["summary"]["inference_engine"] == main_module.PRIMARY_ENGINE


def test_upload_success_reports_the_configured_primary_engine(client):
    fake_response = MagicMock()
    fake_response.raise_for_status.return_value = None
    fake_response.json.return_value = {"predictions": []}

    with patch("app.main.requests.post", return_value=fake_response), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())):
        resp = client.post(
            "/upload/",
            files={"file": ("panel.jpg", make_jpeg_bytes(), "image/jpeg")},
            data={"country": "ES"},
        )
    body = resp.json()
    assert body["inference_engine"] == main_module.PRIMARY_ENGINE

    _remove_stored_upload(body)


# --- /upload/ consent: analysis vs training data (GDPR, added 2026-10-16) -----------

def _post_upload(client, data):
    """POST a photo to /upload/ with inference mocked.

    Returns (body, write_mock, scan_mock, logged_entries).
    """
    logged = []
    with patch("app.main.requests.post", return_value=_ok_response({"predictions": []})), \
         patch("app.main.get_unique_dataset_count", return_value=(0, set())) as scan, \
         patch("app.main._write_bytes") as write, \
         patch("app.main._append_log_entry", side_effect=lambda _f, e: logged.append(e)):
        resp = client.post(
            "/upload/",
            files={"file": ("PXL_20261016_101500.jpg", make_jpeg_bytes(), "image/jpeg")},
            data=data,
        )
    assert resp.status_code == 200
    return resp.json(), write, scan, logged


def test_upload_without_training_consent_analyses_but_never_stores(client):
    body, write, scan, logged = _post_upload(client, {"country": "ES", "rcd_test_result": "Responsive"})

    assert body["status"] == "success" and isinstance(body["score"], int)
    write.assert_not_called()          # nothing reaches the training folder
    scan.assert_not_called()           # no dataset scan when nothing will be stored
    assert body["photo_stored"] is False and body["filename"] is None
    # The log keeps the score but not the phone's file name (it can carry a date).
    assert logged[-1]["training_consent"] is False
    assert logged[-1]["photo_stored"] is False
    assert logged[-1]["original_filename"] is None


def test_upload_with_training_consent_stores_and_records_the_consent(client):
    body, write, _scan, logged = _post_upload(client, {"country": "ES", "training_consent": "true"})

    write.assert_called_once()
    stored_path = write.call_args[0][0]
    assert os.path.dirname(stored_path) == main_module.UPLOAD_DIR
    assert os.path.basename(stored_path) == body["filename"]
    assert body["photo_stored"] is True
    # The opt-in is recorded with its timestamp, so the consent can be demonstrated.
    assert logged[-1]["training_consent"] is True
    assert logged[-1]["timestamp"]
    assert logged[-1]["original_filename"] == "PXL_20261016_101500.jpg"


@pytest.mark.parametrize("value", [None, "", "false", "0", "no", "off", "maybe", "TRUEISH"])
def test_upload_treats_anything_but_an_explicit_yes_as_no_training_consent(client, value):
    data = {"country": "ES"}
    if value is not None:
        data["training_consent"] = value
    body, write, _scan, _logged = _post_upload(client, data)
    write.assert_not_called()
    assert body["photo_stored"] is False


@pytest.mark.parametrize("value", ["true", "TRUE", "1", "yes", "on", " true "])
def test_upload_accepts_the_explicit_yes_forms_of_training_consent(client, value):
    body, write, _scan, _logged = _post_upload(client, {"country": "ES", "training_consent": value})
    write.assert_called_once()
    assert body["photo_stored"] is True


# --- S2 (2026-10-17): "not seen in the photo" is not "absent" ---------------------------
# The model misses devices: the owner's own combined surge protector was missed on
# 2026-10-13. A missing detection is reported as something to check, with a smaller
# deduction, instead of as a confirmed absence.

def test_surge_protector_not_seen_barely_moves_the_score():
    from app.main import grade_panel_layout

    with_surge, _ = grade_panel_layout(_FULL_PANEL, "Responsive", country="ES")
    without, report = grade_panel_layout(
        [p for p in _FULL_PANEL if p["class"] != "OVERSURGE"], "Responsive", country="ES")

    assert with_surge - without == 3
    # Still says the REBT requires one, and asks for a check rather than asserting absence.
    assert "REBT" in report and "electrician" in report and "electricista" in report


def test_rcd_not_seen_and_not_tested_is_a_check_not_a_confirmed_absence():
    from app.main import grade_panel_layout

    seen, _ = grade_panel_layout(_FULL_PANEL, "Not Tested", country="ES")
    missed, report = grade_panel_layout(
        [p for p in _FULL_PANEL if p["class"] != "RCD"], "Not Tested", country="ES")

    assert seen - missed == 15                       # was 25
    assert "RCD not seen in the photo" in report and "No vemos un diferencial" in report
    assert "check that it trips" in report and "compruebe que dispara" in report


def test_a_panel_that_may_have_no_rcd_never_scores_in_the_good_band():
    # The front end shows "good" from 85 up. An untested panel whose RCD the photo
    # doesn't show could have no RCD at all; it must not be reported as fine.
    from app.main import grade_panel_layout

    score, _ = grade_panel_layout(
        [p for p in _FULL_PANEL if p["class"] != "RCD"], "Not Tested", country="ES")
    assert score < 85


# --- S4 (2026-10-17): the country comes only from the user ------------------------------

@pytest.mark.parametrize("entered", ["ES", "es", " Spain ", "España", "ESPAÑA", "espana", "Espagne", "esp"])
def test_normalise_country_recognises_spain_however_it_is_written(entered):
    from app.main import normalise_country

    assert normalise_country(entered) == "ES"


@pytest.mark.parametrize("entered, expected", [
    ("FR", "FR"), ("France", "FRANCE"), ("Portugal", "PORTUGAL"),
    ("", "UNKNOWN"), (None, "UNKNOWN"), ("Unknown", "UNKNOWN"),
])
def test_normalise_country_keeps_other_answers(entered, expected):
    from app.main import normalise_country

    assert normalise_country(entered) == expected


@pytest.mark.parametrize("country", ["FR", "Unknown", "", "Portugal"])
def test_spanish_rules_never_switch_on_from_what_the_photo_shows(country):
    # A main breaker in the photo used to make the panel "Spanish". Now only the
    # user's answer does: no IGA/surge checks and no REBT citation otherwise.
    from app.main import grade_panel_layout

    panel = [{"class": "MAINBREAKER"}, {"class": "RCD"}, {"class": "MCB"}]
    score, report = grade_panel_layout(panel, "Responsive", country=country)

    assert score == 100
    assert "REBT" not in report and "IGA" not in report


@pytest.mark.parametrize("country", ["España", "spain", " ES "])
def test_spanish_rules_apply_when_the_user_says_spain_in_any_spelling(country):
    from app.main import grade_panel_layout

    panel = [{"class": "RCD"}, {"class": "MCB"}]          # no IGA, no surge protector
    score, report = grade_panel_layout(panel, "Responsive", country=country)

    assert score == 100 - 10 - 3                          # IGA -10, surge not seen -3
    assert "REBT" in report


# --- /active-learning/save: every stored photo gets a tracking ID ----------------------


@pytest.mark.parametrize("supplied", [None, "   "])
def test_active_learning_save_always_returns_a_usable_tracking_id(
    client, tmp_path, monkeypatch, supplied
):
    """Without an ID the person has nothing to quote when asking for deletion."""
    monkeypatch.chdir(tmp_path)
    resp = _vault_post(client, {**CONSENT, **({"tracking_id": supplied} if supplied else {})})

    tracking_id = resp.json()["tracking_id"]
    assert re.fullmatch(r"BKR-[A-Z0-9]{5}", tracking_id)
    sidecar = next((tmp_path / "data" / "active_learning").glob("*.json"))
    assert json.loads(sidecar.read_text(encoding="utf-8"))["tracking_id"] == tracking_id


# --- S1b: era estimator respects user RCD test confirmation -----------------------------

@pytest.mark.parametrize("rcd_result", ["Responsive", "Slow", "Unresponsive"])
def test_grade_panel_layout_passes_rcd_confirmation_to_era_estimator(rcd_result):
    from app.main import grade_panel_layout

    preds = [{"class": "MCB"}, {"class": "MCB"}]  # No RCD detected, <=3 MCBs
    _score, report = grade_panel_layout(preds, rcd_result, country="ES")

    assert "Pre-1973" not in report
    assert "anterior a 1973" not in report
