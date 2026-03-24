import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import { mkdtemp, readdir, readFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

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
  const tempDir = await mkdtemp(join(tmpdir(), 'yt-video-'));
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const safeUrl = sanitizeUrl(url.trim());

    // Step 1 — Download all videos as individual mp4 files.
    // -i: skip unavailable/403 videos instead of aborting.
    // yt-dlp exits with code 1 on partial failures even with -i, so we
    // catch and only hard-fail when zero files were downloaded.
    await execAsync(
      `yt-dlp -i ` +
      `-f "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best" ` +
      `--merge-output-format mp4 ` +
      `--extractor-retries 3 ` +
      `--js-runtimes nodejs ` +
      `--no-warnings ` +
      `-o "${tempDir}/%(playlist_index)s - %(title)s.%(ext)s" ` +
      `"${safeUrl}"`,
      { timeout: 3_600_000 }
    ).catch(() => { /* yt-dlp exits 1 on partial failures — handled below */ });

    const parts = (await readdir(tempDir))
      .filter((f) => f.endsWith('.mp4'))
      .sort(); // sort by playlist index prefix

    if (parts.length === 0) throw new Error('No video files were downloaded');

    if (parts.length === 1) {
      // Single video — just return it directly
      const buf = await readFile(join(tempDir, parts[0]));
      return new NextResponse(buf, {
        status: 200,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Disposition': `attachment; filename="${parts[0]}"`,
          'x-filename': parts[0],
        },
      });
    }

    // Step 2 — Concatenate all mp4 files using ffmpeg concat demuxer
    const listPath = join(tempDir, 'filelist.txt');
    const listContent = parts.map((f) => `file '${join(tempDir, f)}'`).join('\n');
    const { writeFile } = await import('fs/promises');
    await writeFile(listPath, listContent);

    const outputPath = join(tempDir, 'playlist.mp4');
    await execAsync(
      `ffmpeg -y -f concat -safe 0 -i "${listPath}" -c copy "${outputPath}"`,
      { timeout: 3_600_000 }
    );

    const videoBuffer = await readFile(outputPath);
    return new NextResponse(videoBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Disposition': 'attachment; filename="playlist.mp4"',
        'x-filename': 'playlist.mp4',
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
