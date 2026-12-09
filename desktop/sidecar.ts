// Desktop app playback service: the same handlers as the website's /api/playback functions,
// run on loopback by the Tauri app (src-tauri/src/sidecar.rs), which proxies to it.
import { createServer } from 'node:http';
import { createSourceResolver } from '../server/source-resolver';
import { createSubtitleSearch } from '../server/subtitle-search';
import { subtitleRoute } from '../server/subtitles';
import { mediaProxyRoute } from '../server/media-proxy';
import { sameOriginPlayback } from '../server/playback-origin';

declare const __TMDB_API_KEY__: string;
declare const __WYZIE_API_KEY__: string;

const routes: [string, (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>][] = [
  ['/api/playback/media', sameOriginPlayback(mediaProxyRoute)],
  ['/api/playback/subtitle-search', sameOriginPlayback(createSubtitleSearch(__WYZIE_API_KEY__ || undefined))],
  ['/api/playback/subtitles', sameOriginPlayback(subtitleRoute)],
  ['/api/playback/sources', sameOriginPlayback(createSourceResolver(__TMDB_API_KEY__ || undefined))],
];

const server = createServer((req, res) => {
  const path = (req.url || '').split('?')[0];
  // Matches vercel.json: /api/playback/media/<name> is the media route with a filename for players.
  const route = routes.find(([prefix]) => path === prefix || path.startsWith(prefix + '/'));
  if (!route) { res.writeHead(404).end(); return; }
  void route[1](req, res);
});

// One stray rejection in a provider must not take playback down for the whole session.
process.on('unhandledRejection', () => console.error('Playback task failed'));
process.on('uncaughtException', error => console.error('Playback error', error.message));

server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  if (address && typeof address === 'object') process.stdout.write(`ADMAX_SIDECAR_PORT=${address.port}\n`);
});

// The app holds our stdin open; when it closes (app quit or crash) we exit too.
process.stdin.resume();
process.stdin.on('end', () => process.exit(0));
process.stdin.on('error', () => process.exit(0));
