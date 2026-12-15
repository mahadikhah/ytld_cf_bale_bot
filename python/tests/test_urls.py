import unittest

from bot.urls import normalize_youtube_url

WATCH = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"


class NormalizeYouTubeUrlTests(unittest.TestCase):
    def test_recognized_forms_become_canonical_watch_url(self):
        cases = [
            "https://www.youtube.com/shorts/dQw4w9WgXcQ",
            "https://youtube.com/shorts/dQw4w9WgXcQ?feature=share",
            "https://m.youtube.com/shorts/dQw4w9WgXcQ?si=abc123",
            "youtube.com/shorts/dQw4w9WgXcQ",
            "https://www.youtube.com/shorts/dQw4w9WgXcQ/",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
            "https://youtu.be/dQw4w9WgXcQ?si=xyz",
            "https://www.youtube.com/live/dQw4w9WgXcQ?si=x",
            "https://www.youtube.com/embed/dQw4w9WgXcQ",
            "https://www.youtube.com/v/dQw4w9WgXcQ",
            "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM",
            "https://youtube-nocookie.com/embed/dQw4w9WgXcQ",
        ]
        for source in cases:
            with self.subTest(source=source):
                self.assertEqual(normalize_youtube_url(source), WATCH)

    def test_preserves_id_characters(self):
        self.assertEqual(
            normalize_youtube_url("https://www.youtube.com/shorts/_-aB3cD4eF5"),
            "https://www.youtube.com/watch?v=_-aB3cD4eF5",
        )

    def test_unrecognized_urls_pass_through_unchanged(self):
        unchanged = [
            "",
            "hello world",
            "https://www.instagram.com/reel/ABC123/",
            "https://example.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/shorts/abc",
        ]
        for source in unchanged:
            with self.subTest(source=source):
                self.assertEqual(normalize_youtube_url(source), source)


if __name__ == "__main__":
    unittest.main()
