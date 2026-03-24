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
  const tempDir = await mkdtemp(join(tmpdir(), 'yt-audio-'));
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const safeUrl = sanitizeUrl(url.trim());

    // Download native audio format (m4a/webm) — no ffmpeg conversion needed,
    // so this works on Vercel and any serverless environment.
    // yt-dlp exits 1 on partial failures with -i, so we resolve unconditionally
    // and check for files afterwards.
    await new Promise<void>((resolve) => {
      const proc = (youtubeDl as any).exec(safeUrl, {
        ignoreErrors: true,
        format: 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
        extractorRetries: 3,
        jsRuntimes: 'nodejs',
        noWarnings: true,
        output: `${tempDir}/%(playlist_index)s - %(title)s.%(ext)s`,
      });
      proc.on('close', () => resolve());
      proc.on('error', () => resolve()); // resolve even on error; checked below
    });

    const files = (await readdir(tempDir)).filter((f) =>
      /\.(m4a|webm|opus|ogg|mp3)$/.test(f)
    );
    if (files.length === 0) throw new Error('No audio files were downloaded');

    // Stream a ZIP back to the client
    const zipPath = join(tempDir, 'playlist_audio.zip');
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 6 } });
      output.on('close', resolve);
      archive.on('error', reject);
      archive.pipe(output);
      for (const f of files) {
        archive.file(join(tempDir, f), { name: f });
      }
      archive.finalize();
    });

    const zipBuffer = await readFile(zipPath);
    return new NextResponse(zipBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="playlist_audio.zip"',
        'x-filename': 'playlist_audio.zip',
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
