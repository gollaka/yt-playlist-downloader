import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import { mkdtemp, readdir, readFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { createWriteStream } from 'fs';
import archiver from 'archiver';

const execAsync = promisify(exec);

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

    // Download best audio for each video as mp3.
    // -i: skip unavailable/403 videos instead of aborting.
    // yt-dlp exits with code 1 when ANY video fails (even with -i), so we
    // catch the rejection and only hard-fail when zero files were downloaded.
    await execAsync(
      `yt-dlp -i -x --audio-format mp3 --audio-quality 0 ` +
      `-f "bestaudio/best" ` +
      `--extractor-retries 3 ` +
      `--js-runtimes nodejs ` +
      `--no-warnings ` +
      `-o "${tempDir}/%(playlist_index)s - %(title)s.%(ext)s" ` +
      `"${safeUrl}"`,
      { timeout: 3_600_000 }
    ).catch(() => { /* yt-dlp exits 1 on partial failures — handled below */ });

    const files = (await readdir(tempDir)).filter((f) => f.endsWith('.mp3'));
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
