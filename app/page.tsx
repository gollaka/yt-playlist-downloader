'use client';

import { useState } from 'react';

interface VideoInfo {
  id: string;
  title: string;
  duration: string;
  thumbnail: string;
  uploader: string;
}

interface PlaylistInfo {
  title: string;
  videos: VideoInfo[];
}

type DownloadMode = 'audio' | 'video';
type Status = 'idle' | 'loading' | 'ready' | 'downloading' | 'error';

export default function Home() {
  const [url, setUrl] = useState('');
  const [playlist, setPlaylist] = useState<PlaylistInfo | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [downloadProgress, setDownloadProgress] = useState('');

  async function fetchPlaylist() {
    if (!url.trim()) return;
    setStatus('loading');
    setPlaylist(null);
    setErrorMsg('');
    try {
      const res = await fetch('/api/playlist-info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch playlist');
      setPlaylist(data);
      setStatus('ready');
    } catch (e: any) {
      setErrorMsg(e.message);
      setStatus('error');
    }
  }

  async function download(mode: DownloadMode) {
    if (!url.trim()) return;
    setStatus('downloading');
    setDownloadProgress(`Preparing ${mode === 'audio' ? 'audio files' : 'merged video'}…`);
    setErrorMsg('');
    try {
      const endpoint = mode === 'audio' ? '/api/download-audio' : '/api/download-video';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Download failed');
      }
      const blob = await res.blob();
      const filename = res.headers.get('x-filename') || (mode === 'audio' ? 'playlist_audio.zip' : 'playlist.mp4');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
      setStatus('ready');
      setDownloadProgress('');
    } catch (e: any) {
      setErrorMsg(e.message);
      setStatus('error');
    }
  }

  const isLoading = status === 'loading';
  const isDownloading = status === 'downloading';
  const busy = isLoading || isDownloading;

  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <div className="text-center mb-10">
        <h1 className="text-4xl font-bold text-white mb-2">YouTube Playlist Downloader</h1>
        <p className="text-gray-400 text-sm">Download all audios as a ZIP, or merge the whole playlist into a single MP4</p>
      </div>

      {/* URL Input */}
      <div className="flex gap-2 mb-6">
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && fetchPlaylist()}
          placeholder="Paste a YouTube playlist URL…"
          disabled={busy}
          className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-red-500 disabled:opacity-50"
        />
        <button
          onClick={fetchPlaylist}
          disabled={busy || !url.trim()}
          className="bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white px-5 py-3 rounded-lg text-sm font-semibold transition-colors"
        >
          {isLoading ? 'Loading…' : 'Fetch'}
        </button>
      </div>

      {/* Error */}
      {status === 'error' && (
        <div className="bg-red-900/40 border border-red-700 text-red-300 rounded-lg px-4 py-3 text-sm mb-6">
          {errorMsg}
        </div>
      )}

      {/* Download progress */}
      {isDownloading && (
        <div className="bg-blue-900/40 border border-blue-700 text-blue-300 rounded-lg px-4 py-3 text-sm mb-6 flex items-center gap-2">
          <span className="animate-spin inline-block w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full" />
          {downloadProgress}
        </div>
      )}

      {/* Playlist info + action buttons */}
      {playlist && status !== 'loading' && (
        <>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 mb-6">
            <h2 className="text-lg font-semibold text-white mb-1">{playlist.title}</h2>
            <p className="text-gray-400 text-sm mb-4">{playlist.videos.length} videos found</p>

            {/* Action buttons */}
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => download('audio')}
                disabled={busy}
                className="flex-1 flex items-center justify-center gap-2 bg-green-700 hover:bg-green-600 disabled:opacity-40 text-white px-4 py-3 rounded-lg text-sm font-semibold transition-colors"
              >
                <span>🎵</span> Download all audio (ZIP / M4A)
              </button>
              <button
                onClick={() => download('video')}
                disabled={busy}
                className="flex-1 flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-600 disabled:opacity-40 text-white px-4 py-3 rounded-lg text-sm font-semibold transition-colors"
              >
                <span>🎬</span> Download all videos (ZIP)
              </button>
            </div>
          </div>

          {/* Video list */}
          <ul className="space-y-2">
            {playlist.videos.map((v, i) => (
              <li
                key={v.id}
                className="flex items-center gap-3 bg-gray-900 border border-gray-800 rounded-lg px-4 py-3"
              >
                <span className="text-gray-500 text-xs w-6 text-right shrink-0">{i + 1}</span>
                <img
                  src={v.thumbnail}
                  alt={v.title}
                  className="w-16 h-10 object-cover rounded shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm text-white truncate">{v.title}</p>
                  <p className="text-xs text-gray-500">{v.uploader} · {v.duration}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="text-center text-gray-600 text-xs mt-10">
        Requires <code className="bg-gray-800 px-1 rounded">yt-dlp</code> and{' '}
        <code className="bg-gray-800 px-1 rounded">ffmpeg</code> installed on the server.
      </p>
    </main>
  );
}
