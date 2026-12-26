import { PassThrough, type Readable } from 'node:stream';
import type { Track } from 'discord-player';
import youtubeDl from 'youtube-dl-exec';

import type { Logger } from './logger';

export { createYoutubeStream };

// Replaces the extractor's built-in yt-dlp streaming, which discards yt-dlp's
// errors: a failed download looked like an empty track and nothing was logged.
function createYoutubeStream({ logger }: { logger: Logger }) {
  return (track: Track) =>
    new Promise<Readable>((resolve, reject) => {
      const ytdlp = youtubeDl.exec(track.url, {
        jsRuntimes: 'node',
        format: track.live ? 'best[height<=360]' : 'bestaudio',
        output: '-',
        noPlaylist: true,
        noWarnings: true,
        noProgress: true,
      });

      const output = new PassThrough();
      let stopped = false;

      const fail = (err: unknown) => {
        // Killing yt-dlp on skip or stop also rejects, which is not a failure.
        if (stopped) return;
        logger.error({ err, url: track.url }, 'yt-dlp failed');
        output.destroy();
        reject(err);
      };

      output.once('close', () => {
        stopped = true;
        ytdlp.kill();
      });

      // Hand the stream over only once there is audio in it, so that a failure
      // reaches the player as an error instead of an empty track.
      ytdlp.stdout?.once('data', (chunk) => {
        output.write(chunk);
        ytdlp.stdout?.pipe(output);
        resolve(output);
      });

      // No-op for the promise if audio has already been handed over.
      ytdlp.then(() => reject(new Error('yt-dlp returned no audio')), fail);
    });
}
