import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

function sanitizeUrl(url: string): string {
  // Only allow youtube.com and youtu.be URLs
  try {
    const parsed = new URL(url);
    if (!['www.youtube.com', 'youtube.com', 'youtu.be', 'm.youtube.com'].includes(parsed.hostname)) {
      throw new Error('Only YouTube URLs are allowed');
    }
    return parsed.toString();
  } catch {
    throw new Error('Invalid URL');
  }
}

export async function POST(req: NextRequest) {
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const safeUrl = sanitizeUrl(url.trim());

    // Fetch playlist metadata (title + flat list of entries) with a 60s timeout
    const { stdout } = await execAsync(
      `yt-dlp --flat-playlist --dump-json --no-warnings "${safeUrl}"`,
      { timeout: 60_000 }
    );

    const lines = stdout.trim().split('\n').filter(Boolean);
    if (lines.length === 0) throw new Error('No videos found in playlist');

    const videos = lines.map((line) => {
      const v = JSON.parse(line);
      const durationSec = v.duration ?? 0;
      const mins = Math.floor(durationSec / 60);
      const secs = String(Math.floor(durationSec % 60)).padStart(2, '0');
      return {
        id: v.id,
        title: v.title ?? v.id,
        duration: durationSec ? `${mins}:${secs}` : 'N/A',
        thumbnail: v.thumbnails?.[0]?.url ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
        uploader: v.uploader ?? v.channel ?? 'Unknown',
      };
    });

    // Playlist title: from first entry's playlist_title or fallback
    const first = JSON.parse(lines[0]);
    const title = first.playlist_title ?? first.playlist ?? 'YouTube Playlist';

    return NextResponse.json({ title, videos });
  } catch (e: any) {
    const msg: string = e?.message ?? 'Unknown error';
    if (msg.includes('Only YouTube') || msg.includes('Invalid URL')) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
