import { NextRequest, NextResponse } from 'next/server';
import youtubeDl from 'youtube-dl-exec';

// Vercel Pro/Enterprise: extend timeout to 5 minutes
export const maxDuration = 300;

function sanitizeUrl(url: string): string {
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

function formatDuration(secs: number): string {
  if (!secs) return 'N/A';
  const m = Math.floor(secs / 60);
  const s = String(Math.floor(secs % 60)).padStart(2, '0');
  return `${m}:${s}`;
}

export async function POST(req: NextRequest) {
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const safeUrl = sanitizeUrl(url.trim());

    // --dump-single-json with --flat-playlist returns one JSON object
    // with an `entries` array — no shell, uses bundled yt-dlp binary.
    const info = await (youtubeDl as any)(safeUrl, {
      flatPlaylist: true,
      dumpSingleJson: true,
      noWarnings: true,
      extractorRetries: 3,
      jsRuntimes: 'nodejs',
    }) as any;

    const entries: any[] = info.entries ?? [];
    if (entries.length === 0) throw new Error('No videos found in playlist');

    const videos = entries.map((v: any) => ({
      id: v.id,
      title: v.title ?? v.id,
      duration: formatDuration(v.duration ?? 0),
      thumbnail: v.thumbnails?.[0]?.url ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
      uploader: v.uploader ?? v.channel ?? 'Unknown',
    }));

    return NextResponse.json({ title: info.title ?? 'YouTube Playlist', videos });
  } catch (e: any) {
    const msg: string = e?.message ?? 'Unknown error';
    if (msg.includes('Only YouTube') || msg.includes('Invalid URL')) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
