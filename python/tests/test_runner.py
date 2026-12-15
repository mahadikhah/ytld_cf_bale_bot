import os
import tempfile
import unittest
from unittest import mock

import bot.runner as runner


class RunnerTests(unittest.TestCase):
    def test_action_map_contains_the_supported_actions(self):
        self.assertEqual(
            set(runner.ACTIONS.keys()),
            {"formats", "download", "music_search", "music_download", "batch_music", "instagram"},
        )

    def test_main_dispatches_action_and_unlocks_queue(self):
        seen = []

        def fake_handler(ctx):
            seen.append(ctx)

        with tempfile.TemporaryDirectory() as tmp:
            cwd = os.getcwd()
            os.chdir(tmp)
            try:
                with mock.patch.dict(runner.ACTIONS, {"download": fake_handler}, clear=True), \
                     mock.patch.object(runner, "ACTION", "download"), \
                     mock.patch.object(runner, "CHAT_ID", 123), \
                     mock.patch.dict(os.environ, {"WORKER_URL": "https://worker.example", "WORKER_SECRET": "secret"}), \
                     mock.patch.object(runner.requests, "post") as post, \
                     mock.patch.object(runner, "send_message") as send_message:
                    runner.main()
                self.assertEqual(len(seen), 1)
                post.assert_called_once_with(
                    "https://worker.example/github/done",
                    json={"secret": "secret", "chat_id": "123"},
                    timeout=5,
                )
                send_message.assert_not_called()
            finally:
                os.chdir(cwd)

    def test_error_saves_artifact_and_exits_nonzero(self):
        def failing_handler(ctx):
            os.makedirs("temp_videos", exist_ok=True)
            path = os.path.join("temp_videos", "video.mp4")
            with open(path, "wb") as f:
                f.write(b"data")
            ctx.out_file = path
            raise Exception("boom")

        with tempfile.TemporaryDirectory() as tmp:
            cwd = os.getcwd()
            os.chdir(tmp)
            try:
                with mock.patch.dict(runner.ACTIONS, {"download": failing_handler}, clear=True), \
                     mock.patch.object(runner, "ACTION", "download"), \
                     mock.patch.object(runner, "CHAT_ID", 123), \
                     mock.patch.dict(os.environ, {"WORKER_URL": "", "WORKER_SECRET": ""}), \
                     mock.patch.object(runner, "send_message") as send_message:
                    with self.assertRaises(SystemExit) as raised:
                        runner.main()
                self.assertEqual(raised.exception.code, 1)
                send_message.assert_called_once_with("⚠️ Error: boom")
                self.assertTrue(os.path.exists(os.path.join("artifacts", "video.mp4")))
                self.assertFalse(os.path.exists("temp_videos"))
            finally:
                os.chdir(cwd)


if __name__ == "__main__":
    unittest.main()
