import { NextRequest, NextResponse } from 'next/server';
import youtubeDl from 'youtube-dl-exec';
import { mkdtemp, readdir, readFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { createWriteStream } from 'fs';
import archiver from 'archiver';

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

export async function POST(req: NextRequest) {
  const tempDir = await mkdtemp(join(tmpdir(), 'yt-video-'));
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const safeUrl = sanitizeUrl(url.trim());

    // Download all videos as individual mp4 files using bundled yt-dlp binary.
    // Uses 'best[ext=mp4]/best' (pre-merged single stream) — no ffmpeg needed,
    // so this works on Vercel and any serverless environment.
    // yt-dlp exits 1 on partial failures with -i, resolved unconditionally.
    await new Promise<void>((resolve) => {
      const proc = (youtubeDl as any).exec(safeUrl, {
        ignoreErrors: true,
        format: 'best[ext=mp4]/best',
        extractorRetries: 3,
        jsRuntimes: 'nodejs',
        noWarnings: true,
        output: `${tempDir}/%(playlist_index)s - %(title)s.%(ext)s`,
      });
      proc.on('close', () => resolve());
      proc.on('error', () => resolve());
    });

    const parts = (await readdir(tempDir))
      .filter((f) => /\.(mp4|webm|mkv)$/.test(f))
      .sort();

    if (parts.length === 0) throw new Error('No video files were downloaded');

    // ZIP all individual video files — no ffmpeg concat required
    const zipPath = join(tempDir, 'playlist_videos.zip');
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 1 } }); // level 1: fast, videos are already compressed
      output.on('close', resolve);
      archive.on('error', reject);
      archive.pipe(output);
      for (const f of parts) {
        archive.file(join(tempDir, f), { name: f });
      }
      archive.finalize();
    });

    const zipBuffer = await readFile(zipPath);
    return new NextResponse(zipBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="playlist_videos.zip"',
        'x-filename': 'playlist_videos.zip',
      },
    });
  } catch (e: any) {
    const msg: string = e?.message ?? 'Unknown error';
    if (msg.includes('Only YouTube') || msg.includes('Invalid URL')) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
