import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {dateFromSearch} from '../site/assets/calendar.js';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('download canonicals preserve PDF discovery and immutable caching within Pages limits', () => {
  const headers = read('public/_headers');
  assert.match(headers, /\/downloads\/\*\n  Cache-Control: public, max-age=31536000, immutable\n  Link: <https:\/\/kalendorius365\.lt\/downloads\/:splat>; rel="canonical"/);
  assert.ok(headers.split('\n').filter(line => line.startsWith('/')).length <= 100);
  assert.doesNotMatch(headers.split('/downloads/*\n')[1].split('\n/')[0], /noindex/);
});

test('misread PDF and preview paths resolve once to the corresponding canonical file without a wildcard', () => {
  const legacy = read('data/legacy-pdf-encoding-paths.txt').trim().split('\n');
  const redirects = read('public/_redirects').trim().split('\n');
  const bySource = new Map(redirects.map(line => line.split(' ')));
  const targets = new Set(legacy.flatMap(key => [bySource.get(key), bySource.get(key.replace(/\.pdf$/, ".webp"))]));
  assert.equal(targets.size, 134);
  assert.ok(redirects.length <= 2000);
  for (const line of redirects) assert.ok(Buffer.byteLength(line) <= 1000);
  const aliases = redirects.filter(rule => /^\/downloads\/\S*%/.test(rule));
  assert.equal(aliases.length, targets.size);
  for (const rule of aliases) {
    const [source, target, code] = rule.split(' ');
    assert.equal(code, '301');
    assert.ok(targets.delete(target));
    assert.ok(!bySource.has(target));
    assert.doesNotMatch(source, /[*:]/);
    assert.match(decodeURIComponent(target), /^\/downloads\/.*\.(pdf|webp)$/);
  }
  assert.equal(targets.size, 0);
});

test('retired dataset links recover narrowly and historical months retain their actual dates', () => {
  const redirects = read('public/_redirects').trim().split('\n');
  const recovered = redirects.filter(line => line.startsWith('/assets/releases/') && line.includes('/namedays/'));
  assert.equal(recovered.length, 11);
  for (const rule of recovered) assert.match(rule, /^\/assets\/releases\/[0-9a-f]{20}\/data\/namedays\/cc-by-sa-4\.0\.json \/assets\/data\/namedays\/cc-by-sa-4\.0\.json 301$/);
  assert.equal(new Set(redirects.map(rule => rule.split(' ')[0])).size, redirects.length);
  const {months} = JSON.parse(read('data/calendar.json'));
  assert.equal(redirects.filter(rule => rule.startsWith('/2026/')).length, 12);
  for (const [index, [month]] of months.entries()) {
    const date = `2026-${String(index + 1).padStart(2, '0')}-01`;
    assert.ok(redirects.includes(`/2026/${month}/ /?data=${date} 301`));
    assert.equal(dateFromSearch(`?data=${date}`), date);
  }
  assert.ok(!redirects.some(rule => rule.startsWith('/cdn-cgi/')));
});

test('HTML dataset download remains durable while runtime JSON retains its immutable revision', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k365-dataset-'));
  try {
    fs.mkdirSync(path.join(dir, 'assets/data/namedays'), {recursive:true});
    fs.writeFileSync(path.join(dir, 'assets/data/namedays/cc-by-sa-4.0.json'), '{"records":[]}');
    fs.writeFileSync(path.join(dir, 'assets/app.js'), 'fetch("/assets/data/namedays/cc-by-sa-4.0.json");');
    fs.writeFileSync(path.join(dir, 'index.html'), '<a download href="/assets/data/namedays/cc-by-sa-4.0.json">JSON</a><script src="/assets/app.js"></script>');
    const manifest = JSON.parse(execFileSync(process.env.K365_RUBY || 'ruby', ['-r',path.join(root,'lib/asset_release.rb'),'-e','puts AssetRelease.publish(ARGV.fetch(0)).to_json',dir], {encoding:'utf8'}));
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    assert.match(html, /download href="\/assets\/data\/namedays\/cc-by-sa-4\.0\.json"/);
    const script = fs.readFileSync(path.join(dir, manifest.assets['/assets/app.js'].url), 'utf8');
    assert.ok(script.includes(manifest.assets['/assets/data/namedays/cc-by-sa-4.0.json'].url));
  } finally {fs.rmSync(dir, {recursive:true, force:true});}
});

test('superseded releases redirect only the known files without changing module names', () => {
  const redirects = read('public/_redirects').trim().split('\n');
  const retired = read('data/legacy-browser-assets.txt').trim().split('\n');
  assert.equal(retired.length, 27);
  assert.ok(redirects.includes('/orai/sitemap.xml /sitemap-orai.xml 301'));
  assert.ok(redirects.includes('/sitemaps/main.xml /sitemap.xml 301'));
  const fonts = retired.filter(name => name.endsWith('.woff2'));
  assert.equal(fonts.length, 4);
  for (const key of fonts) {
    const font = fs.readFileSync(path.join(root, 'public/assets/fonts', path.basename(key)));
    assert.equal(font.toString('ascii', 0, 4), 'wOF2');
  }
  assert.equal(new Set(retired).size, retired.length);
  for (const key of retired) {
    const target = key.replace(/^\/assets\/releases\/[0-9a-f]{20}\//, '/assets/');
    assert.notEqual(key, target);
    assert.ok(fs.existsSync(path.join(root, 'public', target)));
    assert.ok(redirects.includes(key + ' ' + target + ' 301'));
    assert.ok(!redirects.some(r => r.startsWith(target + ' ')));
  }
  assert.ok(redirects.includes('/downloads/metiniai/2028/2028-met /2028/#metiniai-sablonai 301'));
});

test('the retired print index reaches the public catalogue without exposing internal build data', () => {
  const redirects = read('public/_redirects').trim().split('\n');
  assert.deepEqual(redirects.filter(r => r.startsWith('/assets/data/manifest.json ')),
    ['/assets/data/manifest.json /assets/data/print-catalog.json 301']);
  assert.ok(!redirects.some(r => r.startsWith('/assets/data/print-catalog.json ')));
  assert.ok(!fs.existsSync(path.join(root, 'public/assets/data/manifest.json')));
  const assets = Object.values(JSON.parse(read('public/assets/data/print-catalog.json'))).flat();
  assert.equal(assets.length, 520);
  for (const asset of assets) {
    assert.ok(asset.pdf.endsWith('.pdf') && asset.webp.endsWith('.webp'));
    assert.ok(!('verification' in asset));
  }
});
