import { describe, it, expect } from 'vitest';
import { extractYouTubeId } from '../src/features/youtube/url';
import { extractInstagramUrl } from '../src/features/instagram';

describe('extractYouTubeId', () => {
  const cases: Array<[string, string | null]> = [
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ?feature=share', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ?si=abc123', 'dQw4w9WgXcQ'],
    ['youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ/', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=xyz', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?si=x', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/v/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM', 'dQw4w9WgXcQ'],
    ['https://youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['check this https://www.youtube.com/shorts/dQw4w9WgXcQ\nnice clip', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ.', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/_-aB3cD4eF5', '_-aB3cD4eF5'],
    ['HTTPS://WWW.YOUTUBE.COM/SHORTS/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://example.com/watch?v=dQw4w9WgXcQ', null],
    ['https://www.youtube.com/shorts/abc', null],
    ['https://www.youtube.com/shorts/abcdefghijkl', null],
    ['hello world', null],
    ['https://www.youtube.com/', null],
    ['https://www.youtube.com/watch?v=short', null],
    ['https://www.youtube.com/shorts/', null],
    ['https://notyoutube.com/shorts/dQw4w9WgXcQ', null],
    ['https://www.youtube.com.evil.com/shorts/dQw4w9WgXcQ', null],
    ['https://myyoutu.be/dQw4w9WgXcQ', null],
  ];

  it.each(cases)('%s -> %s', (input, expected) => {
    expect(extractYouTubeId(input)).toBe(expected);
  });
});

describe('extractInstagramUrl', () => {
  it('matches instagram post/reel URLs', () => {
    expect(extractInstagramUrl('look https://www.instagram.com/reel/ABC123/ nice')).toBe('https://www.instagram.com/reel/ABC123');
    expect(extractInstagramUrl('https://instagram.com/someuser/p/XYZ_1/')).toBe('https://instagram.com/someuser/p/XYZ_1');
    expect(extractInstagramUrl('no links here')).toBeNull();
  });
});
