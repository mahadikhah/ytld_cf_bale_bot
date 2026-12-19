import json
import unittest
from unittest import mock

from bot.channels import monitor
from bot.channels.feed import parse_feed, select_new_entries

FEED_XML = """<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
      xmlns:media="http://search.yahoo.com/mrss/"
      xmlns="http://www.w3.org/2005/Atom">
  <title>Carwow</title>
  <entry>
    <yt:videoId>NEW2</yt:videoId>
    <title>Newest video</title>
    <published>2026-03-03T10:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/NEW2/hqdefault.jpg"/>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>NEW1</yt:videoId>
    <title>Newer video</title>
    <published>2026-03-02T10:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/NEW1/hqdefault.jpg"/>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>OLD1</yt:videoId>
    <title>Old video</title>
    <published>2026-03-01T10:00:00+00:00</published>
  </entry>
</feed>
"""


class FakeBale:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    def api(self, method, payload):
        self.calls.append((method, payload))
        return self.responses.get(method)


class FakeResponse:
    def __init__(self, status_code, text="", headers=None, reason="Service Unavailable", url="https://example.test"):
        self.status_code = status_code
        self.text = text
        self.headers = headers or {}
        self.reason = reason
        self.url = url

    def raise_for_status(self):
        if self.status_code >= 400:
            raise monitor.requests.exceptions.HTTPError(
                f"{self.status_code} Error for url: {self.url}", response=self
            )


class FeedTests(unittest.TestCase):
    def test_parse_feed_reads_entries_in_order_with_thumbnail(self):
        title, entries = parse_feed(FEED_XML)
        self.assertEqual(title, "Carwow")
        self.assertEqual([e["video_id"] for e in entries], ["NEW2", "NEW1", "OLD1"])
        self.assertEqual(entries[0]["title"], "Newest video")
        self.assertEqual(entries[0]["thumbnail_url"], "https://i.ytimg.com/vi/NEW2/hqdefault.jpg")
        self.assertIsNone(entries[2]["thumbnail_url"])
        self.assertEqual(entries[0]["published"], "2026-03-03T10:00:00+00:00")

    def test_select_new_entries_baseline_returns_nothing(self):
        _, entries = parse_feed(FEED_XML)
        self.assertEqual(select_new_entries(entries), [])
        self.assertEqual(select_new_entries(entries, None, None), [])

    def test_select_new_entries_uses_last_video_id(self):
        _, entries = parse_feed(FEED_XML)
        new = select_new_entries(entries, "OLD1", "2026-03-01T10:00:00+00:00")
        self.assertEqual([e["video_id"] for e in new], ["NEW1", "NEW2"])

    def test_select_new_entries_falls_back_to_published_when_id_missing(self):
        _, entries = parse_feed(FEED_XML)
        new = select_new_entries(entries, "MISSING", "2026-03-01T12:00:00+00:00")
        self.assertEqual([e["video_id"] for e in new], ["NEW1", "NEW2"])

    def test_select_new_entries_caps_at_last_video(self):
        _, entries = parse_feed(FEED_XML)
        new = select_new_entries(entries, "NEW2", "2026-03-03T10:00:00+00:00")
        self.assertEqual(new, [])

    def test_select_new_entries_with_published_missing_and_id_missing_returns_nothing(self):
        _, entries = parse_feed(FEED_XML)
        self.assertEqual(select_new_entries(entries, "MISSING", None), [])


class FetchFeedTests(unittest.TestCase):
    @mock.patch("bot.channels.monitor.time.sleep")
    @mock.patch("bot.channels.monitor.requests.get")
    def test_retries_transient_503_until_success(self, get, sleep):
        get.side_effect = [
            FakeResponse(503),
            FakeResponse(503),
            FakeResponse(200, text=FEED_XML),
        ]
        self.assertEqual(monitor.fetch_feed("UCtest"), FEED_XML)
        self.assertEqual(get.call_count, 3)
        self.assertEqual(sleep.call_count, 2)
        # Requests must carry browser-like headers, not just a bare User-Agent.
        self.assertIn("Accept", get.call_args.kwargs["headers"])
        self.assertIn("Referer", get.call_args.kwargs["headers"])

    @mock.patch("bot.channels.monitor.time.sleep")
    @mock.patch("bot.channels.monitor.requests.get")
    def test_falls_back_to_alternate_feed_url(self, get, sleep):
        get.side_effect = [
            FakeResponse(503),
            FakeResponse(503),
            FakeResponse(503),
            FakeResponse(503),
            FakeResponse(200, text=FEED_XML),
        ]
        self.assertEqual(monitor.fetch_feed("UCtest"), FEED_XML)
        self.assertEqual(get.call_count, 5)
        self.assertIn("m.youtube.com", get.call_args.args[0])

    @mock.patch("bot.channels.monitor.call_worker", return_value={"xml": FEED_XML})
    @mock.patch("bot.channels.monitor.time.sleep")
    @mock.patch("bot.channels.monitor.requests.get")
    def test_falls_back_to_worker_proxy(self, get, sleep, call_worker):
        get.return_value = FakeResponse(503)
        self.assertEqual(
            monitor.fetch_feed("UCtest", "https://worker.example", "secret"),
            FEED_XML,
        )
        call_worker.assert_called_once_with(
            "https://worker.example",
            "secret",
            "/channels/feed",
            {"channel_id": "UCtest"},
        )

    @mock.patch("bot.channels.monitor.time.sleep")
    @mock.patch("bot.channels.monitor.requests.get")
    def test_non_retryable_status_raises_immediately(self, get, sleep):
        get.return_value = FakeResponse(404, reason="Not Found")
        with self.assertRaises(monitor.requests.exceptions.HTTPError):
            monitor.fetch_feed("UCtest")
        self.assertEqual(get.call_count, 1)
        sleep.assert_not_called()

    @mock.patch("bot.channels.monitor.time.sleep")
    @mock.patch("bot.channels.monitor.requests.get")
    def test_raises_primary_error_when_all_attempts_fail(self, get, sleep):
        get.return_value = FakeResponse(503)
        with self.assertRaises(monitor.requests.exceptions.HTTPError):
            monitor.fetch_feed("UCtest")
        # 4 attempts on primary + 4 on fallback.
        self.assertEqual(get.call_count, 8)


class AlertTests(unittest.TestCase):
    def test_sends_photo_with_caption_when_thumbnail_exists(self):
        bale = FakeBale({"sendPhoto": {"ok": True}})
        entry = {
            "video_id": "VID1",
            "title": "Hello",
            "thumbnail_url": "https://i.ytimg.com/vi/VID1/hqdefault.jpg",
        }
        ok = monitor.send_alert(bale, 999, "Carwow", entry)
        self.assertTrue(ok)
        self.assertEqual(len(bale.calls), 1)
        method, payload = bale.calls[0]
        self.assertEqual(method, "sendPhoto")
        self.assertEqual(payload["chat_id"], 999)
        self.assertEqual(payload["photo"], entry["thumbnail_url"])
        self.assertIn("New video from Carwow", payload["caption"])
        self.assertIn("Hello", payload["caption"])
        self.assertIn("https://www.youtube.com/watch?v=VID1", payload["caption"])

    def test_falls_back_to_text_when_photo_fails(self):
        bale = FakeBale({"sendPhoto": {"ok": False}, "sendMessage": {"ok": True}})
        entry = {
            "video_id": "VID1",
            "title": "Hello",
            "thumbnail_url": "https://i.ytimg.com/vi/VID1/hqdefault.jpg",
        }
        ok = monitor.send_alert(bale, 999, "Carwow", entry)
        self.assertTrue(ok)
        self.assertEqual([m for m, _ in bale.calls], ["sendPhoto", "sendMessage"])
        self.assertIn("https://www.youtube.com/watch?v=VID1", bale.calls[1][1]["text"])

    def test_sends_text_when_no_thumbnail(self):
        bale = FakeBale({"sendMessage": {"ok": True}})
        entry = {"video_id": "VID1", "title": "Hello", "thumbnail_url": None}
        ok = monitor.send_alert(bale, 999, "Carwow", entry)
        self.assertTrue(ok)
        self.assertEqual([m for m, _ in bale.calls], ["sendMessage"])

    def test_returns_false_when_both_methods_fail(self):
        bale = FakeBale({"sendPhoto": {"ok": False}, "sendMessage": {"ok": False}})
        entry = {
            "video_id": "VID1",
            "title": "Hello",
            "thumbnail_url": "https://i.ytimg.com/vi/VID1/hqdefault.jpg",
        }
        self.assertFalse(monitor.send_alert(bale, 999, "Carwow", entry))


class CheckChannelTests(unittest.TestCase):
    @mock.patch("bot.channels.monitor.call_worker")
    @mock.patch("bot.channels.monitor.send_alert")
    @mock.patch("bot.channels.monitor.fetch_feed", return_value=FEED_XML)
    def test_sends_new_entries_and_updates_state(self, fetch_feed, send_alert, call_worker):
        send_alert.return_value = True
        bale = object()
        channel = {
            "id": "UCtest",
            "title": "Carwow",
            "lastVideoId": "OLD1",
            "lastPublished": "2026-03-01T10:00:00+00:00",
        }
        count = monitor.check_channel(bale, 999, "https://worker", "secret", channel)

        self.assertEqual(count, 2)
        self.assertEqual(
            [call.args[3]["video_id"] for call in send_alert.call_args_list],
            ["NEW1", "NEW2"],
        )
        call_worker.assert_called_once_with(
            "https://worker",
            "secret",
            "/channels/state",
            {"updates": [{
                "id": "UCtest",
                "lastVideoId": "NEW2",
                "lastPublished": "2026-03-03T10:00:00+00:00",
            }]},
        )

    @mock.patch("bot.channels.monitor.call_worker")
    @mock.patch("bot.channels.monitor.send_alert")
    @mock.patch("bot.channels.monitor.fetch_feed", return_value=FEED_XML)
    def test_baselines_channel_without_state(self, fetch_feed, send_alert, call_worker):
        channel = {"id": "UCtest", "title": "Carwow"}
        count = monitor.check_channel(object(), 999, "https://worker", "secret", channel)
        self.assertEqual(count, 0)
        send_alert.assert_not_called()
        call_worker.assert_called_once()
        self.assertEqual(
            call_worker.call_args.args[3]["updates"][0]["lastVideoId"], "NEW2"
        )

    @mock.patch("bot.channels.monitor.call_worker")
    @mock.patch("bot.channels.monitor.send_alert", return_value=False)
    @mock.patch("bot.channels.monitor.fetch_feed", return_value=FEED_XML)
    def test_does_not_advance_state_when_alert_fails(self, fetch_feed, send_alert, call_worker):
        channel = {
            "id": "UCtest",
            "title": "Carwow",
            "lastVideoId": "OLD1",
            "lastPublished": "2026-03-01T10:00:00+00:00",
        }
        with self.assertRaises(RuntimeError):
            monitor.check_channel(object(), 999, "https://worker", "secret", channel)
        call_worker.assert_not_called()


class YtdlpFallbackTests(unittest.TestCase):
    @mock.patch("bot.channels.monitor.os.path.exists", return_value=False)
    @mock.patch("bot.channels.monitor.subprocess.run")
    def test_parses_ytdlp_flat_playlist_output(self, run, exists):
        run.return_value = mock.Mock(
            returncode=0,
            stderr="",
            stdout="\n".join([
                json.dumps({
                    "id": "VIDEO123456",
                    "title": "First video",
                    "thumbnails": [{"url": "https://i.ytimg.com/vi/VIDEO123456/hqdefault.jpg"}],
                }),
                json.dumps({
                    "id": "VIDEO123456",
                    "title": "Duplicate ignored",
                }),
                json.dumps({
                    "id": "VIDEO654321",
                    "title": "Second video",
                    "timestamp": 1766000000,
                }),
            ]),
        )
        entries = monitor.fetch_entries_via_ytdlp("UCtest")
        self.assertEqual([e["video_id"] for e in entries], ["VIDEO123456", "VIDEO654321"])
        self.assertEqual(entries[0]["title"], "First video")
        self.assertEqual(
            entries[0]["thumbnail_url"],
            "https://i.ytimg.com/vi/VIDEO123456/hqdefault.jpg",
        )
        self.assertEqual(entries[1]["published"], "2025-12-17T19:33:20+00:00")
        cmd = run.call_args.args[0]
        self.assertEqual(cmd[0], "yt-dlp")
        self.assertIn("https://www.youtube.com/channel/UCtest/videos", cmd)

    @mock.patch("bot.channels.monitor.os.path.exists", return_value=True)
    @mock.patch("bot.channels.monitor.subprocess.run")
    def test_uses_cookies_file_when_present(self, run, exists):
        run.return_value = mock.Mock(
            returncode=0,
            stderr="",
            stdout=json.dumps({"id": "VIDEO123456", "title": "Video"}),
        )
        monitor.fetch_entries_via_ytdlp("UCtest")
        cmd = run.call_args.args[0]
        self.assertIn("--cookies", cmd)
        self.assertIn("cookies.txt", cmd)

    @mock.patch("bot.channels.monitor.os.path.exists", return_value=False)
    @mock.patch("bot.channels.monitor.subprocess.run", side_effect=FileNotFoundError)
    def test_returns_none_when_ytdlp_is_missing(self, run, exists):
        self.assertIsNone(monitor.fetch_entries_via_ytdlp("UCtest"))

    @mock.patch("bot.channels.monitor.os.path.exists", return_value=False)
    @mock.patch("bot.channels.monitor.subprocess.run")
    def test_returns_none_on_ytdlp_failure(self, run, exists):
        run.return_value = mock.Mock(returncode=1, stderr="ERROR: blocked", stdout="")
        self.assertIsNone(monitor.fetch_entries_via_ytdlp("UCtest"))


class CheckChannelFallbackTests(unittest.TestCase):
    @mock.patch("bot.channels.monitor.call_worker")
    @mock.patch("bot.channels.monitor.send_alert", return_value=True)
    @mock.patch("bot.channels.monitor.fetch_entries_via_ytdlp")
    @mock.patch("bot.channels.monitor.fetch_feed", side_effect=RuntimeError("503"))
    def test_uses_ytdlp_entries_when_all_feed_sources_fail(
        self, fetch_feed, ytdlp, send_alert, call_worker
    ):
        ytdlp.return_value = [
            {"video_id": "NEW1", "title": "New", "published": "", "thumbnail_url": None},
            {"video_id": "OLD1", "title": "Old", "published": "", "thumbnail_url": None},
        ]
        channel = {
            "id": "UCtest",
            "title": "Carwow",
            "lastVideoId": "OLD1",
            "lastPublished": "2026-03-01T10:00:00+00:00",
        }
        count = monitor.check_channel(object(), 999, "https://worker", "secret", channel)
        self.assertEqual(count, 1)
        self.assertEqual(send_alert.call_args.args[3]["video_id"], "NEW1")
        call_worker.assert_called_once()
        self.assertEqual(
            call_worker.call_args.args[3]["updates"][0]["lastVideoId"], "NEW1"
        )

    @mock.patch("bot.channels.monitor.fetch_entries_via_ytdlp", return_value=None)
    @mock.patch("bot.channels.monitor.fetch_feed", side_effect=RuntimeError("503"))
    def test_raises_original_error_when_ytdlp_also_fails(self, fetch_feed, ytdlp):
        channel = {"id": "UCtest", "title": "Carwow"}
        with self.assertRaises(RuntimeError):
            monitor.check_channel(object(), 999, "https://worker", "secret", channel)


class MainTests(unittest.TestCase):
    @mock.patch("bot.channels.monitor.time.sleep")
    @mock.patch("bot.channels.monitor.BaleMessenger")
    @mock.patch("bot.channels.monitor.check_channel")
    @mock.patch("bot.channels.monitor.call_worker")
    @mock.patch.dict("os.environ", {
        "WORKER_URL": "https://worker.example/",
        "WORKER_SECRET": "secret",
        "BALE_BOT_TOKEN": "bale-token",
        "ADMIN_CHAT_ID": "999",
    }, clear=False)
    def test_continues_after_one_channel_fails_and_exits_nonzero(self, call_worker, check_channel, messenger, sleep):
        channels = [
            {"id": "UCfirst", "title": "First"},
            {"id": "UCsecond", "title": "Second"},
        ]
        call_worker.return_value = {"channels": channels}
        check_channel.side_effect = [RuntimeError("feed down"), 1]

        with self.assertRaises(SystemExit) as raised:
            monitor.main()

        self.assertEqual(raised.exception.code, 1)
        self.assertEqual(check_channel.call_count, 2)
        messenger.assert_called_once_with("bale-token", 999)
        self.assertEqual(check_channel.call_args_list[1].args[4]["id"], "UCsecond")
        # Channels are spaced out to avoid YouTube rate limiting.
        sleep.assert_called_once()


if __name__ == "__main__":
    unittest.main()
