"""Nothing else runs this: it is off until SENTRY_DSN is set, and an option the
library has dropped would then stop the server from starting."""
import sentry_sdk

import main


def test_it_starts_and_sends_nobodys_data():
    try:
        main.start_sentry("https://key@localhost/1")
        collected = sentry_sdk.get_client().options["data_collection"]
        assert collected["user_info"] is False and not collected["http_bodies"]
    finally:
        sentry_sdk.get_client().close(timeout=0)
        sentry_sdk.get_global_scope().set_client(None)
