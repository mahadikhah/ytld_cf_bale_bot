import unittest

from bot.media import parse_formats
from bot.messaging import format_progress_bar


class ParseFormatsTests(unittest.TestCase):
    def test_labels_dedup_and_sort_match_legacy_behavior(self):
        data = {
            "title": "Video",
            "duration": 100,
            "formats": [
                {"format_id": "137", "vcodec": "avc1.640028", "height": 1080, "filesize": 104857600, "format_note": "1080p", "tbr": 5000},
                {"format_id": "18", "vcodec": "avc1", "height": 360, "filesize": 10485760, "format_note": "", "tbr": None},
                {"format_id": "140", "vcodec": "none", "height": 0, "filesize": 1, "format_note": "", "tbr": None},
                {"format_id": "22", "vcodec": "avc1", "height": 720, "filesize": 52428800, "format_note": "720p60", "tbr": None},
                {"format_id": "137b", "vcodec": "avc1", "height": 1080, "filesize": 104857600, "format_note": "1080p", "tbr": None},
            ],
        }
        title, duration, formats = parse_formats(data)
        self.assertEqual(title, "Video")
        self.assertEqual(duration, 100)
        self.assertEqual(
            formats,
            [
                {"format_id": "137", "label": "FHD (avc1) - 60 MB", "height": 1080, "size": 104857600},
                {"format_id": "22", "label": "HD 60 (avc1) - 50 MB", "height": 720, "size": 52428800},
                {"format_id": "18", "label": "LD (avc1) - 10 MB", "height": 360, "size": 10485760},
            ],
        )

    def test_unknown_height_and_missing_size(self):
        data = {
            "title": "T",
            "formats": [
                {"format_id": "1", "vcodec": "vp9", "height": 1440, "format_note": "", "tbr": None},
            ],
        }
        _, _, formats = parse_formats(data)
        self.assertEqual(
            formats,
            [{"format_id": "1", "label": "QHD (vp9) - ? MB", "height": 1440, "size": 0}],
        )


class ProgressBarTests(unittest.TestCase):
    def test_progress_bar(self):
        self.assertEqual(
            format_progress_bar("file.mp4", 25 * 1024 * 1024, 57 * 1024 * 1024),
            "📥 *file.mp4*  [████░░░░░░] 44% · 25/57 MB",
        )
        self.assertEqual(
            format_progress_bar("file.mp4", 0, 0),
            "📥 *file.mp4*  [░░░░░░░░░░] 0% · 0/? MB",
        )


if __name__ == "__main__":
    unittest.main()
