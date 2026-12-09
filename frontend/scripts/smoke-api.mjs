// Integration smoke test: drives a running production build of the Next.js app that talks to a running
// FastAPI backend (API data mode) through the passenger flows and every admin screen, then checks the
// backend state through the API. It needs the seeded development administrator (or the credentials
// given below) and changes data: the research row of TIA, one source, one partner, one invited user,
// one community report, one IMDF import record (the draft itself is restored) and one newly published map
// version of the demo airport.
//
//   BASE_URL=http://127.0.0.1:3000 API_URL=http://127.0.0.1:8000 \
//   ADMIN_EMAIL=admin@aeronav.local ADMIN_PASSWORD=... npm run smoke:api
//
// Screenshots go to SMOKE_OUT (default frontend/test-results/smoke-api). Exit code 1 when a step fails.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = (process.env.BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const out = process.env.SMOKE_OUT ?? new URL('../test-results/smoke-api/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const TS = Date.now().toString(36);
const VERSION = `1.1.${Date.now() % 100000}`;
const API_HOST = (process.env.API_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '');
const API = `${API_HOST}/api/v1`;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@aeronav.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'AeroNav-Demo-2026';
const adminToken = async () => { const raw = await page.evaluate(() => sessionStorage.getItem('aeronav.admin.token')); return raw ? raw.replace(/^"|"$/g, '') : null; };
const api = async (method, path, data) => { const t = await adminToken(); const r = await page.request.fetch(`${API}${path}`, { method, data, headers: { Authorization: `Bearer ${t}` } }); if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${(await r.text()).slice(0, 200)}`); return r.json(); };
const errors = []; const apiCalls = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`));
page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
page.on('response', (r) => { if (r.url().startsWith(API_HOST)) apiCalls.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}${new URL(r.url()).search.slice(0, 40)}`); });
const steps = [];
const step = async (name, fn) => { try { await fn(); steps.push(`ok   ${name}`); } catch (e) { steps.push(`FAIL ${name}: ${String(e.message ?? e).split('\n')[0].slice(0, 200)}`); await page.screenshot({ path: `${out}/fail-${steps.length}.png` }).catch(() => {}); await page.keyboard.press('Escape').catch(() => {}); } };
const selectDemoAirport = async () => { const select = page.getByLabel('Airport', { exact: true }).first(); await select.waitFor({ timeout: 10000 }); const value = await select.locator('option', { hasText: 'AeroNav International' }).first().getAttribute('value'); if ((await select.inputValue()) !== value) { await select.selectOption(value); await page.waitForURL(/airport=|\/editor\//, { timeout: 10000 }).catch(() => {}); } await page.waitForLoadState('networkidle').catch(() => {}); };
const dialog = () => page.getByRole('dialog');
const ensureDraft = async () => { try { await api('GET', '/admin/airports/demo/draft'); } catch { await api('POST', '/admin/airports/demo/draft'); } };

await step('landing /en', async () => { const r = await page.goto(`${base}/en`, { waitUntil: 'networkidle' }); if (!r.ok()) throw new Error(`status ${r.status()}`); await page.getByRole('heading', { level: 1 }).waitFor(); });
await step('root redirects to a locale', async () => { const r = await page.goto(`${base}/`, { waitUntil: 'networkidle' }); if (!/\/(en|sq|de)/.test(page.url())) throw new Error(page.url()); });
await step('manifest + sw served', async () => { for (const p of ['/manifest.webmanifest', '/sw.js', '/vendor/maplibre-gl-worker.mjs', '/fonts/glyphs/Inter-Regular/0-255.pbf']) { const r = await page.request.get(base + p); if (!r.ok()) throw new Error(`${p} → ${r.status()}`); } });
await step('sq landing text', async () => { await page.goto(`${base}/sq`, { waitUntil: 'networkidle' }); const h = await page.getByRole('heading', { level: 1 }).textContent(); if (!/aeroport/i.test(h)) throw new Error(h); });
await step('home search via API', async () => {
  await page.goto(`${base}/en/app`, { waitUntil: 'networkidle' });
  const search = page.getByPlaceholder(/Search airport, city, country/i).first();
  await search.fill('Prishtina');
  await page.getByText(/Prishtina/).first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: `${out}/01-home-search.png` });
});
await step('airport detail PRN basic info', async () => {
  await page.goto(`${base}/en/app/airports/PRN`, { waitUntil: 'networkidle' });
  await page.getByText('Basic information').first().waitFor({ timeout: 10000 });
  await page.getByText(/Only basic airport information is available/).waitFor();
  await page.screenshot({ path: `${out}/02-airport-prn.png` });
});
await step('demo map from API + route', async () => {
  await page.goto(`${base}/en/app/map/DMO`, { waitUntil: 'networkidle' });
  await page.locator('.maplibregl-canvas').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /Select your current location/i }).click();
  await page.getByPlaceholder(/Search gates/i).fill('entrance');
  await page.getByRole('button', { name: /Main entrance|Entrance/i }).first().click();
  await page.getByRole('button', { name: /Select a destination/i }).click();
  await page.getByPlaceholder(/Search gates/i).fill('B7');
  await page.getByRole('button', { name: /Gate B7/i }).first().click();
  await page.getByText(/Security control required/).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Show directions/i }).click();
  await page.getByRole('button', { name: /Start navigation/i }).click();
  await page.getByText(/Step 1 of/).waitFor();
  await page.screenshot({ path: `${out}/03-map-route.png` });
});
await step('language switch during navigation keeps route', async () => {
  await page.getByRole('radio', { name: 'de' }).first().click();
  await page.getByText(/Schritt 1 von/).waitFor({ timeout: 10000 });
  if (!page.url().includes('/de/')) throw new Error(`url ${page.url()}`);
  await page.screenshot({ path: `${out}/04-map-de.png` });
});
await step('flights page simulated label', async () => {
  await page.goto(`${base}/en/app/flights`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: `${out}/05-flights.png` });
});
await step('admin login against backend', async () => {
  await page.goto(`${base}/en/admin`, { waitUntil: 'networkidle' });
  await page.getByLabel(/e-?mail/i).fill(ADMIN_EMAIL);
  await page.getByLabel(/password/i).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByText('Airports in registry').waitFor({ timeout: 15000 });
  await page.getByText('auth.login').first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: `${out}/06-admin-overview.png` });
});
await step('admin changes the password in the header sheet and back', async () => {
  const temp = `Smoke-${TS}-temporary-1`;
  try {
    await page.getByRole('button', { name: 'Change password' }).click();
    const d = dialog();
    await d.getByLabel('Current password').fill('definitely-wrong');
    await d.getByLabel('New password', { exact: true }).fill(temp);
    await d.getByLabel('Repeat new password').fill(temp);
    await d.getByRole('button', { name: 'Save' }).click();
    await d.getByText('The current password is incorrect.').waitFor({ timeout: 10000 });
    await d.getByLabel('Current password').fill(ADMIN_PASSWORD);
    await d.getByRole('button', { name: 'Save' }).click();
    await page.getByText('Password changed.').waitFor({ timeout: 10000 });
    const old = await page.request.post(`${API}/auth/login`, { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
    if (old.status() !== 401) throw new Error(`old password still accepted → ${old.status()}`);
    const fresh = await page.request.post(`${API}/auth/login`, { data: { email: ADMIN_EMAIL, password: temp } });
    if (!fresh.ok()) throw new Error(`new password rejected → ${fresh.status()}`);
  } finally {
    // Always restore the seeded password so the smoke test stays repeatable (400 = it was never changed).
    const t = await adminToken();
    const r = await page.request.fetch(`${API}/auth/me/password`, { method: 'PUT', data: { currentPassword: temp, newPassword: ADMIN_PASSWORD }, headers: { Authorization: `Bearer ${t}` } });
    if (r.status() !== 204 && r.status() !== 400) throw new Error(`restoring the password → ${r.status()}`);
  }
});
const NAV_PATHS = { Airports: '/admin/airports', 'Map editor': '/admin/editor', 'Data imports': '/admin/imports', 'Sources & licences': '/admin/sources', Validation: '/admin/validation', 'Map versions': '/admin/versions', 'Mapping research': '/admin/research', 'Community reports': '/admin/community', 'Flight integrations': '/admin/flights', Analytics: '/admin/analytics', Partners: '/admin/partners', 'Users & roles': '/admin/users' };
const nav = async (label) => {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.locator('nav a:visible', { hasText: label }).first().click();
  const path = NAV_PATHS[label];
  if (path) await page.waitForURL((u) => u.pathname.includes(path), { timeout: 15000 });
  await page.waitForLoadState('networkidle').catch(() => {});
};
await step('admin airports list + detail', async () => {
  await nav('Airports');
  await page.getByText(/AeroNav International/).first().waitFor({ timeout: 10000 });
  await page.getByText(/AeroNav International/).first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/07-admin-airport.png` });
});
await step('admin sources', async () => { await nav('Sources & licences'); await page.getByRole('table').first().waitFor({ timeout: 10000 }); await page.screenshot({ path: `${out}/08-admin-sources.png` }); });
await step('admin validation run', async () => {
  await ensureDraft();
  await nav('Validation');
  await selectDemoAirport().catch(() => {});
  await page.getByRole('button', { name: 'Run validation' }).click();
  await page.getByText(/\/ 100/).waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${out}/09-admin-validation.png` });
});
await step(`admin versions + publish ${VERSION}`, async () => {
  await nav('Map versions');
  await selectDemoAirport().catch(() => {});
  const publish = page.getByRole('button', { name: 'Publish', exact: true });
  await publish.waitFor({ timeout: 10000 });
  await page.waitForTimeout(1500);
  if (await publish.isDisabled()) throw new Error('publish disabled');
  await page.getByLabel(/^Version/i).fill(VERSION);
  await page.getByLabel(/Changelog/i).fill('Integration smoke test publish');
  await publish.click();
  await page.getByText('Version published.').waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${out}/10-admin-published.png` });
});
await step('admin editor loads draft', async () => {
  await nav('Map editor');
  await selectDemoAirport();
  // Publishing consumes the draft; the editor offers to create the next one from the published package.
  const create = page.getByRole('button', { name: 'Create draft' });
  if (await create.isVisible({ timeout: 3000 }).catch(() => false)) { await create.click(); await page.getByText('Draft created.').waitFor({ timeout: 15000 }); }
  await page.locator('.maplibregl-canvas').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/11-admin-editor.png` });
});
await step('admin generates the routing graph from the demo corridors and the draft is restored afterwards', async () => {
  const before = await api('GET', '/admin/airports/demo/draft');
  try {
    const generate = page.getByRole('button', { name: 'Generate routing graph' });
    await generate.waitFor({ timeout: 10000 });
    if (await generate.isDisabled()) throw new Error('generate button disabled although the backend is connected');
    await generate.click();
    await page.getByText('Routing graph generated.').waitFor({ timeout: 60000 });
    const report = dialog().filter({ hasText: 'Generation report' });
    await report.waitFor({ timeout: 10000 });
    const text = await report.textContent();
    if (!/nodes\s*\d+/i.test(text) || !/Checkpoints\s*[1-9]/.test(text)) throw new Error(`unexpected report: ${text.slice(0, 200)}`);
    await page.screenshot({ path: `${out}/11b-admin-generate-graph.png` });
    await page.keyboard.press('Escape');
    const after = await api('GET', '/admin/airports/demo/draft');
    const generated = after.nodes.filter((n) => n.id.startsWith('auto_')).length;
    if (generated < 100) throw new Error(`only ${generated} generated nodes`);
    if (!after.nodes.some((n) => n.id === before.nodes[0].id)) throw new Error('hand-made nodes were dropped');
    const validation = await api('POST', '/admin/maps/validate', { airportId: 'demo' });
    const rules = validation.errors.map((e) => e.rule);
    if (rules.includes('edge_crosses_wall') || rules.includes('zone_transition_without_checkpoint')) throw new Error(`validation errors: ${rules.join(', ')}`);
    const audit = await api('GET', '/admin/audit?action=map.generate_graph&limit=1');
    if (!audit.length || audit[0].details.nodesCreated !== generated) throw new Error('audit entry missing or inconsistent');
  } finally {
    await api('PUT', '/admin/airports/demo/draft', before);
  }
});
await step('admin previews and imports the fictional IMDF sample, then hands its candidates to the editor; the draft is restored afterwards', async () => {
  const before = await api('GET', '/admin/airports/demo/draft');
  try {
    await nav('Data imports');
    await selectDemoAirport();
    const importsBefore = (await api('GET', '/admin/maps/imports?airportId=demo')).length;
    await page.getByLabel('Choose a GeoJSON file or an IMDF archive (.zip)').setInputFiles(new URL('../e2e/fixtures/aeronav-imdf-sample-fictional.zip', import.meta.url).pathname);
    await page.getByRole('button', { name: 'Preview conversion' }).click();
    const preview = page.getByTestId('imdf-preview');
    await preview.getByText('A dry run against the current draft.', { exact: false }).waitFor({ timeout: 30000 });
    const text = (await preview.textContent()) ?? '';
    for (const expected of ['AeroNav IMDF sample terminal (fictional)', '4 gates', 'Rail station', 'Passport control was found', 'IMDF has no category for customs']) if (!text.includes(expected)) throw new Error(`preview lacks "${expected}": ${text.slice(0, 200)}`);
    if ((await api('GET', '/admin/maps/imports?airportId=demo')).length !== importsBefore) throw new Error('the dry run stored an import');
    await page.screenshot({ path: `${out}/12a-admin-imdf-preview.png`, fullPage: true });
    await page.getByRole('button', { name: 'Run import' }).click();
    await page.getByRole('button', { name: 'Download candidates' }).waitFor({ timeout: 30000 });
    await page.screenshot({ path: `${out}/12b-admin-imdf-imported.png`, fullPage: true });
    const history = await api('GET', '/admin/maps/imports?airportId=demo');
    if (history.length !== importsBefore + 1 || history[0].format !== 'imdf' || history[0].zonesImported !== 4) throw new Error(`unexpected import record: ${JSON.stringify(history[0]).slice(0, 200)}`);
    const draft = await api('GET', '/admin/airports/demo/draft');
    if (!draft.floors.some((f) => f.level === -1 && f.name.en === 'Rail station')) throw new Error('the IMDF level -1 was not created with its name');
    await page.getByRole('link', { name: 'Open the editor with these candidates' }).click();
    await page.getByText('Candidates of the IMDF import', { exact: false }).waitFor({ timeout: 20000 });
    await page.getByText('35 candidates', { exact: false }).waitFor({ timeout: 10000 });
    await page.screenshot({ path: `${out}/12c-admin-imdf-editor-candidates.png` });
  } finally {
    await api('PUT', '/admin/airports/demo/draft', before);
  }
});
await step('admin imports/research/community/users render', async () => {
  for (const l of ['Data imports', 'Mapping research', 'Community reports', 'Users & roles', 'Flight integrations', 'Analytics', 'Partners']) { await nav(l); await page.waitForTimeout(800); }
  // the published-map catalogue is served by the API and shown read-only
  await nav('Mapping research');
  await page.getByRole('columnheader', { name: 'Published maps' }).waitFor({ timeout: 10000 });
  await page.getByText('checked 2026-12-07').first().waitFor({ timeout: 10000 });
  const research = await api('GET', '/admin/research');
  if (!research.some((r) => r.mapSources && r.mapSources.officialMaps.length > 0)) throw new Error('no research row carries published maps');
  await page.screenshot({ path: `${out}/12-admin-users.png` });
});
await step('admin research edit + save maps enums both ways', async () => {
  await nav('Research');
  const row = page.getByRole('row', { name: /Tirana International/ }).first();
  await row.waitFor({ timeout: 10000 });
  await row.getByRole('button', { name: 'Edit research' }).click();
  const form = dialog();
  await form.getByLabel('Public map').selectOption('yes');
  await form.getByLabel('Licensing').selectOption('restricted');
  await form.getByLabel('Routing readiness').selectOption('partial');
  await form.getByLabel('Priority').selectOption('high');
  await form.getByLabel('Mapped gates').fill('12');
  await form.getByLabel('Data freshness').fill('2026-11-01');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Research saved.').waitFor({ timeout: 15000 });
  const rows = await api('GET', '/admin/research');
  const tia = rows.find((row) => row.iata === 'TIA');
  const expected = { publicMapAvailable: true, licensingStatus: 'blocked', routingReadiness: 'preliminary', developmentPriority: 1, mappedGates: 12, dataFreshness: '2026-11-01' };
  for (const [k, v] of Object.entries(expected)) if (tia[k] !== v) throw new Error(`${k}=${JSON.stringify(tia[k])} expected ${v}`);
  await page.getByRole('row', { name: /Tirana International/ }).first().getByText('Restricted').waitFor({ timeout: 10000 });
  await page.screenshot({ path: `${out}/13-admin-research.png` });
});
await step('admin source registration (accuracy text ↔ percent)', async () => {
  await nav('Sources & licences');
  await page.getByRole('button', { name: 'Register source' }).click();
  const form = dialog();
  await form.getByLabel('Source name').fill(`Smoke survey ${TS}`);
  await form.locator('input[list="an-licences"]').fill('CC-BY-4.0');
  await form.getByLabel(/Data completeness/).fill('80');
  await form.getByLabel(/Data accuracy/).fill('70');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Source saved.').waitFor({ timeout: 15000 });
  const row = page.getByRole('row', { name: new RegExp(`Smoke survey ${TS}`) }).first();
  await row.waitFor({ timeout: 10000 });
  if (!/80% \/ 70%/.test(await row.textContent())) throw new Error(await row.textContent());
  const sources = await api('GET', '/admin/sources');
  const created = sources.find((x) => x.name === `Smoke survey ${TS}`);
  if (!created || created.accuracy !== '70%' || created.completeness !== 80 || created.approvalStatus !== 'pending') throw new Error(JSON.stringify(created).slice(0, 200));
});
await step('admin partner creation requires an airport and maps the contact', async () => {
  await nav('Partners');
  await page.getByRole('button', { name: 'Add partner' }).click();
  const form = dialog();
  const save = form.getByRole('button', { name: 'Save', exact: true });
  await save.waitFor({ timeout: 10000 });
  if (!(await save.isDisabled())) throw new Error('save enabled without an airport');
  await form.getByLabel('Airport', { exact: true }).selectOption({ index: 1 });
  await form.getByLabel('Name', { exact: true }).fill(`Smoke Partner ${TS}`);
  await form.getByLabel('Contact', { exact: true }).fill('partner@example.org');
  await save.click();
  await page.getByText('Partner saved.').waitFor({ timeout: 15000 });
  await page.getByRole('row', { name: new RegExp(`Smoke Partner ${TS}`) }).first().waitFor({ timeout: 10000 });
  const partners = await api('GET', '/admin/partners/airport');
  const created = partners.find((x) => x.organisation === `Smoke Partner ${TS}`);
  if (!created || created.contactEmail !== 'partner@example.org' || !created.airportId) throw new Error(JSON.stringify(created).slice(0, 200));
  await page.screenshot({ path: `${out}/14-admin-partners.png` });
});
await step('admin user invitation shows a one-time temporary password that works', async () => {
  await nav('Users');
  const email = `smoke-${TS}@example.org`;
  await page.getByLabel(/e-?mail/i).fill(email);
  await page.getByRole('button', { name: 'Invite user' }).click();
  await page.getByText(/Temporary password for/).waitFor({ timeout: 15000 });
  const password = (await page.locator('code').last().textContent()).trim();
  if (password.length < 12) throw new Error(`password too short: ${password}`);
  const login = await page.request.post(`${API}/auth/login`, { data: { email, password } });
  if (!login.ok()) throw new Error(`login with temporary password → ${login.status()}`);
  if ((await login.json()).user.role !== 'data_reviewer') throw new Error('unexpected role');
  await page.getByRole('row', { name: new RegExp(email) }).first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: `${out}/15-admin-users.png` });
});
await step('community report reaches the moderation queue with its IATA code', async () => {
  const desc = `Smoke test report ${TS}: arrow points the wrong way near gate A12.`;
  const submitted = await page.request.post(`${API}/community/report`, { data: { iata: 'DMO', type: 'wrong_directions', description: desc, targetType: 'gate', targetId: 'gate_A12', locale: 'sq' } });
  if (submitted.status() !== 201 && submitted.status() !== 200) throw new Error(`submit → ${submitted.status()}`);
  await nav('Community');
  const card = page.locator('.p-4', { hasText: desc }).first();
  await card.waitFor({ timeout: 10000 });
  if (!/DMO/.test(await card.textContent())) throw new Error('IATA missing on card');
  await card.getByLabel('Moderator notes').fill('Which floor?');
  await card.getByRole('button', { name: 'Request more information' }).click();
  await page.getByText('Report updated.').waitFor({ timeout: 15000 });
  const reports = await api('GET', '/admin/community/reports?status=needs_info');
  const found = reports.find((x) => x.description === desc);
  if (!found || found.iata !== 'DMO' || found.reviews.at(-1)?.notes !== 'Which floor?') throw new Error(JSON.stringify(found).slice(0, 200));
  await page.screenshot({ path: `${out}/16-admin-community.png` });
});
await step('analytics marks untracked counters and imports history loads', async () => {
  await nav('Analytics');
  await page.getByText('Route calculations').waitFor({ timeout: 10000 });
  await page.getByText('Not tracked by the server').first().waitFor({ timeout: 10000 });
  if (await page.getByText('Demonstration data').count()) throw new Error('live server analytics labelled as demonstration data');
  await page.screenshot({ path: `${out}/17-admin-analytics.png` });
  await nav('Imports');
  await page.getByText('Import history').waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  if (!apiCalls.some((c) => c.startsWith('200 GET /api/v1/admin/maps/imports'))) throw new Error('imports history not fetched');
});
await step(`passenger sees published version ${VERSION}`, async () => {
  const r = await page.request.get(`${API}/airports/DMO/coverage`);
  const j = await r.json(); if (j.mapVersion !== VERSION) throw new Error(JSON.stringify(j).slice(0, 200));
});
console.log(steps.join('\n'));
console.log('--- api calls (unique) ---');
console.log([...new Set(apiCalls)].join('\n'));
console.log('--- errors ---');
console.log(errors.slice(0, 25).join('\n') || 'none');
await browser.close();
process.exitCode = steps.some((s) => s.startsWith('FAIL')) ? 1 : 0;
