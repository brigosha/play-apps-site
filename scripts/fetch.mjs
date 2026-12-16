import gplay from 'google-play-scraper';
import fs from 'fs';
import { GoogleAuth } from 'google-auth-library';

const DEV_ID = '8828102754895181440';
const GRADLE = ['app-repo/android/app/build.gradle', '../Aulas/android/app/build.gradle'].find(p => fs.existsSync(p));
const ids = new Set();

fs.readFileSync('packages.txt', 'utf8').split('\n').map(s => s.trim()).filter(Boolean).forEach(id => ids.add(id));

if (GRADLE) {
  for (const m of fs.readFileSync(GRADLE, 'utf8').matchAll(/applicationId\s+["']([\w.]+)["']/g)) ids.add(m[1]);
}

async function reportingApiPackages () {
  const raw = process.env.PLAY_SA_KEY || (fs.existsSync('key.json') ? fs.readFileSync('key.json', 'utf8') : null);
  if (!raw) return null;
  const client = await new GoogleAuth({ credentials: JSON.parse(raw), scopes: ['https://www.googleapis.com/auth/playdeveloperreporting'] }).getClient();
  const out = [];
  let pageToken;
  do {
    const url = 'https://playdeveloperreporting.googleapis.com/v1beta1/apps:search?pageSize=1000' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    const { data } = await client.request({ url });
    (data.apps || []).forEach(a => out.push(a.packageName));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return out;
}

try {
  const fromApi = await reportingApiPackages();
  if (fromApi) { fromApi.forEach(id => ids.add(id)); console.log(`Reporting API: ${fromApi.length} apps`); }
  else console.log('Reporting API: no key, skipped');
} catch (e) {
  console.warn('Reporting API failed:', e.response?.data?.error?.message || e.message);
}

try {
  (await gplay.developer({ devId: DEV_ID, num: 200, lang: 'en', country: 'in' })).forEach(a => ids.add(a.appId));
} catch (e) {
  console.warn('Developer page read failed:', e.message);
}

const apps = [];
const skipped = [];
for (const appId of ids) {
  try {
    const a = await gplay.app({ appId, lang: 'en', country: 'in' });
    if (a.developerId !== DEV_ID) { skipped.push(`${appId} (other developer)`); continue; }
    apps.push({ id: a.appId, name: a.title, icon: a.icon, url: a.url, rating: a.scoreText || null });
  } catch {
    skipped.push(`${appId} (not on Play)`);
  }
}

if (!apps.length) {
  console.error('No apps found; keeping the previous apps.json');
  process.exit(1);
}

apps.sort((a, b) => a.name.localeCompare(b.name));
const old = fs.existsSync('apps.json') ? JSON.parse(fs.readFileSync('apps.json', 'utf8')).apps : [];
if (JSON.stringify(old) === JSON.stringify(apps)) {
  if (!fs.existsSync('apps.js')) fs.writeFileSync('apps.js', 'window.APPS_DATA = ' + fs.readFileSync('apps.json', 'utf8').trim() + ';\n');
  console.log(`No change (${apps.length} apps)`);
} else {
  const json = JSON.stringify({ updatedAt: new Date().toISOString(), apps }, null, 2);
  fs.writeFileSync('apps.json', json + '\n');
  fs.writeFileSync('apps.js', 'window.APPS_DATA = ' + json + ';\n');
  console.log(`Updated: ${apps.length} apps`);
}
if (skipped.length) console.log('Skipped:', skipped.join(', '));
