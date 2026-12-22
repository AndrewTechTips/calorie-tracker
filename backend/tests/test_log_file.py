import logging

import pytest

import log_file


@pytest.fixture
def start(monkeypatch):
    handlers = []

    def _start(folder):
        monkeypatch.setenv("LOG_DIR", str(folder))
        handlers.append(log_file.start())
        return handlers[-1]

    yield _start
    for handler in filter(None, handlers):
        for name in (None, "uvicorn"):
            logging.getLogger(name).removeHandler(handler)
        handler.close()


def test_what_goes_wrong_is_kept_and_what_people_do_is_not(start, tmp_path):
    handler = start(tmp_path)
    logging.getLogger("services.gemini_service").error("the AI did not answer")
    logging.getLogger("services.gemini_service").warning("quota is low")
    logging.getLogger("services.gemini_service").info("priced 'sarmale'")
    logging.getLogger("uvicorn.error").warning("shutting down")
    access = logging.getLogger("uvicorn.access")
    propagate, access.propagate = access.propagate, False  # as uvicorn sets it
    access.warning("GET /logs from 1.2.3.4")
    access.propagate = propagate
    text = (tmp_path / "app.log").read_text()
    assert "ERROR services.gemini_service: the AI did not answer" in text
    assert text.count("shutting down") >= 1
    assert "1.2.3.4" not in text and "sarmale" not in text
    assert (handler.when, handler.backupCount) == ("MIDNIGHT", 14)


def test_without_a_folder_there_is_no_file(monkeypatch):
    monkeypatch.delenv("LOG_DIR", raising=False)
    assert log_file.start() is None


def test_a_folder_that_cannot_be_written_does_not_stop_the_server(start, tmp_path):
    assert start(tmp_path / "missing") is None
