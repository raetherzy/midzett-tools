interface DiscordFingerprint {
  browserVersion: string;
  buildNumber: number;
  userAgent: string;
}

const REQUEST_TIMEOUT_MS = 10_000;
const ASSET_LIMIT = 80;
const ASSET_BATCH_SIZE = 4;

async function fetchText(url: string, userAgent: string): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return response.text();
}

async function getBrowserVersion(): Promise<string> {
  const response = await fetch(
    'https://versionhistory.googleapis.com/v1/chrome/platforms/win/channels/stable/versions',
    { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
  );
  if (!response.ok) throw new Error(`Chrome version lookup returned HTTP ${response.status}`);

  const data = (await response.json()) as { versions?: Array<{ version?: string }> };
  const version = data.versions?.[0]?.version?.split('.')[0];
  if (!version || !/^\d+$/.test(version)) throw new Error('Chrome version lookup returned invalid data');
  return `${version}.0.0.0`;
}

async function getBuildNumber(userAgent: string): Promise<number> {
  const html = await fetchText('https://discord.com/login', userAgent);
  const assets = [...html.matchAll(/assets\/([a-z0-9._-]+)\.js/gi)]
    .map((match) => `https://discord.com/assets/${match[1]}.js`)
    .slice(-ASSET_LIMIT)
    .reverse();

  for (let index = 0; index < assets.length; index += ASSET_BATCH_SIZE) {
    const batch = assets.slice(index, index + ASSET_BATCH_SIZE);
    const scripts = await Promise.all(
      batch.map(async (url) => {
        try {
          return await fetchText(url, userAgent);
        } catch {
          return '';
        }
      }),
    );
    for (const script of scripts) {
      const build = script.match(/build_number:"(\d+)"/);
      if (build) return Number(build[1]);
    }
  }

  throw new Error('Could not find the current Discord client build number');
}

export async function getDiscordFingerprint(): Promise<DiscordFingerprint> {
  const browserVersion = await getBrowserVersion();
  const userAgent =
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
    `(KHTML, like Gecko) Chrome/${browserVersion} Safari/537.36`;
  const buildNumber = await getBuildNumber(userAgent);

  return { browserVersion, buildNumber, userAgent };
}
