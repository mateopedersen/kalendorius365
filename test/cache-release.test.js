import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root=path.resolve(import.meta.dirname,'..');
const ruby=process.env.K365_RUBY || 'ruby';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

test('share records keep their original URLs without a second copy in each runtime', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k365-share-cache-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const folder = path.join(dir, 'assets/sharing/records');
  fs.mkdirSync(folder, {recursive: true});
  const record = '/assets/sharing/records/horoscope-test.json';
  fs.writeFileSync(path.join(dir, 'assets/sharing/loader.js'), 'fetch("' + record + '")');
  fs.writeFileSync(path.join(dir, 'assets/sharing/catalog.json'), '{}');
  const revisions = ['first', 'next'].map(day => {
    fs.writeFileSync(path.join(dir,record), JSON.stringify({day}));
    const run = spawnSync(ruby, ['-r',path.join(root,'lib/asset_release.rb'),'-e',
      'puts JSON.generate(AssetRelease.publish(ARGV.fetch(0)))',dir], {encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    const m = JSON.parse(run.stdout);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,record))).day, day);
    assert.equal(m.assets[record], undefined);
    assert.ok(m.assets['/assets/sharing/catalog.json']);
    assert.equal(fs.readFileSync(path.join(dir,m.assets['/assets/sharing/loader.js'].url),'utf8'), 'fetch("' + record + '")');
    return m.revision;
  });
  assert.equal(revisions[0], revisions[1]);
});

test('asset revisions change for data-only edits and preserve module/data paths without deleting user storage',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'k365-cache-'));
 try {
  fs.mkdirSync(path.join(dir,'assets/data'),{recursive:true});
  fs.writeFileSync(path.join(dir,'index.html'),'<script src="/assets/common.js?v=old"></script><link href="/assets/style.css?v=old">');
  fs.writeFileSync(path.join(dir,'assets/common.js'),'import { value } from "./engine.js"; fetch("/assets/data/search.json");');
  fs.writeFileSync(path.join(dir,'assets/engine.js'),'export const value=new URL("./data/search.json",import.meta.url);');
  fs.writeFileSync(path.join(dir,'assets/style.css'),'body{color:black}');
  fs.writeFileSync(path.join(dir,'assets/data/search.json'),'["first"]');
  const run=()=>{
   const result=spawnSync(ruby,['-r',path.join(root,'lib/asset_release.rb'),'-e','dir=ARGV.fetch(0); before=AssetRelease.previous_revisions(dir); puts AssetRelease.publish(dir,previous:before).to_json',dir],{encoding:'utf8'});
   assert.equal(result.status,0,result.stderr);
   return JSON.parse(result.stdout);
  };
  const originalSource=fs.readFileSync(path.join(dir,'assets/common.js'),'utf8');
  const first=run();
  assert.match(first.revision,/^[0-9a-f]{20}$/);
  const module=first.assets['/assets/common.js'];
  const bytes=fs.readFileSync(path.join(dir,module.url));
  assert.equal(sha(bytes),module.sha256);
  assert.match(bytes.toString(),/from "\.\/engine\.js"/);
  assert.ok(bytes.includes(Buffer.from(first.assets['/assets/data/search.json'].url)));
  assert.ok(fs.readFileSync(path.join(dir,'index.html'),'utf8').includes(module.url));
  assert.ok(fs.readFileSync(path.join(dir,'assets/common.js'),'utf8').includes(first.assets['/assets/engine.js'].url));
  // Simulate a fresh Jekyll copy from source on each build.
  fs.writeFileSync(path.join(dir,'assets/common.js'),originalSource);
  fs.writeFileSync(path.join(dir,'assets/engine.js'),'export const value=new URL("./data/search.json",import.meta.url);');
  fs.writeFileSync(path.join(dir,'index.html'),'<script src="/assets/common.js?v=old"></script>');
  const stable=run();
  assert.equal(first.revision,stable.revision,'same source produces the same cache key');
  fs.writeFileSync(path.join(dir,'assets/common.js'),originalSource);
  fs.writeFileSync(path.join(dir,'assets/engine.js'),'export const value=new URL("./data/search.json",import.meta.url);');
  fs.writeFileSync(path.join(dir,'assets/data/search.json'),'["changed by daily publishing"]');
  fs.writeFileSync(path.join(dir,'index.html'),'<script src="/assets/common.js?v=old"></script>');
  const second=run();
  assert.notEqual(first.revision,second.revision,'data-only publication changes the asset cache key');
  assert.ok(second.retained_revisions.includes(first.revision));
  assert.ok(fs.existsSync(path.join(dir,module.url)),'already open tabs retain the previous immutable module');
  assert.doesNotMatch(fs.readFileSync(path.join(root,'lib/asset_release.rb'),'utf8'),/localStorage|indexedDB|caches\.delete/);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('generated release manifest matches every emitted immutable byte and stays within Cloudflare header limits',()=>{
 const publicDir=path.join(root,'public');
 const manifest=JSON.parse(fs.readFileSync(path.join(publicDir,'assets/release-manifest.json')));
 assert.ok(Object.keys(manifest.assets).length>30);
 for (const item of Object.values(manifest.assets)) {
  assert.ok(item.url.startsWith(`/assets/releases/${manifest.revision}/`));
  assert.equal(sha(fs.readFileSync(path.join(publicDir,item.url))),item.sha256,item.url);
 }
 const headers=fs.readFileSync(path.join(publicDir,'_headers'),'utf8');
 assert.ok(headers.split('\n').filter(line=>line.startsWith('/')).length<=100);
 assert.match(headers,/\/assets\/releases\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
 assert.match(headers,/\/assets\/data\/\*\n  Cache-Control: public, no-cache, max-age=0, must-revalidate/);
 assert.match(headers,/\/assets\/releases\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
 for(const extension of ['js','css']){
  assert.ok(headers.includes(`/assets/:filename.${extension}\n  Cache-Control: public, no-cache, max-age=0, must-revalidate\n`));
 }
 assert.match(headers,/(?:^|\n)\/\n  Cache-Control: public, no-cache, max-age=0, must-revalidate/);
 assert.ok(manifest.retained_revisions.length<=3);
 const annual=manifest.assets['/assets/data/year-print-assets.json'];
 assert.ok(annual,'verified annual print choices are included in the immutable release');
 assert.equal(fs.existsSync(path.join(publicDir,'assets/data/year-print-assets.json')),false,'the generated annual data is not left at a mutable root URL');
 const choices=JSON.parse(fs.readFileSync(path.join(publicDir,annual.url),'utf8')).assets;
 assert.equal(choices.length,40);
 for(const year of [2027,2028,2029,2030])assert.equal(choices.filter(item=>item.year===year&&item.kind==='annual'&&item.verification.status==='passed').length,10);
 assert.equal(fs.existsSync(path.join(publicDir,'assets/data/manifest.json')),false,'the internal print manifest remains unpublished');
});

test('previous immutable releases survive Jekyll destination cleanup',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'k365-retain-'));
 const stash=fs.mkdtempSync(path.join(os.tmpdir(),'k365-stash-'));
 try {
  const revisions=['a'.repeat(20),'b'.repeat(20),'c'.repeat(20)];
  fs.mkdirSync(path.join(dir,'assets/releases'),{recursive:true});
  fs.writeFileSync(path.join(dir,'assets/release-manifest.json'),JSON.stringify({retained_revisions:revisions}));
  for(const revision of revisions){
   fs.mkdirSync(path.join(dir,'assets/releases',revision),{recursive:true});
   fs.writeFileSync(path.join(dir,'assets/releases',revision,'app.js'),`import "/assets/releases/${revision}/engine.js";`);
   fs.writeFileSync(path.join(dir,'assets/releases',revision,'engine.js'),`// complete module ${revision}`);
  }
  const source=`dir=ARGV.fetch(0); stash=ARGV.fetch(1); previous=AssetRelease.previous_revisions(dir); AssetRelease.stash_previous_releases(dir,stash,previous); FileUtils.rm_rf(File.join(dir,'assets','releases')); FileUtils.mkdir_p(File.join(dir,'assets','releases')); AssetRelease.restore_previous_releases(dir,stash,previous)`;
  const result=spawnSync(ruby,['-r',path.join(root,'lib/asset_release.rb'),'-e',source,dir,stash],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.ok(fs.existsSync(path.join(dir,'assets/releases',revisions[0],'app.js')));
  assert.ok(fs.existsSync(path.join(dir,'assets/releases',revisions[1],'app.js')));
  assert.ok(fs.existsSync(path.join(dir,'assets/releases',revisions[2],'app.js')),'keep all three until the next revision is known');
 } finally {
  fs.rmSync(dir,{recursive:true,force:true});
  fs.rmSync(stash,{recursive:true,force:true});
 }
});

test('incomplete historical module graphs are not re-published as retained releases',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'k365-prune-incomplete-'));
 const stash=fs.mkdtempSync(path.join(os.tmpdir(),'k365-prune-stash-'));
 try{
  const revision='d'.repeat(20),conflicted='e'.repeat(20);
  fs.mkdirSync(path.join(stash,revision),{recursive:true});
  fs.writeFileSync(path.join(stash,revision,'editor.js'),'import "./missing.js";');
  fs.mkdirSync(path.join(stash,conflicted),{recursive:true});
  fs.writeFileSync(path.join(stash,conflicted,'scene.js'),'<<<<<<< HEAD\nconst a=1;\n=======\nconst b=2;\n>>>>>>> main\n');
  const source=`dir,stash,revision,conflicted=ARGV; restored=AssetRelease.restore_previous_releases(dir,stash,[revision,conflicted]); puts JSON.generate(restored)`;
  const result=spawnSync(ruby,['-r',path.join(root,'lib/asset_release.rb'),'-e',source,dir,stash,revision,conflicted],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),[]);
  assert.equal(fs.existsSync(path.join(dir,'assets','releases',revision)),false);
  assert.equal(fs.existsSync(path.join(dir,'assets','releases',conflicted)),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(stash,{recursive:true,force:true});}
});

test('unchanged clean rebuilds retain two previous revisions and a fourth release prunes only the oldest',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'k365-stable-retain-'));
 const stash=fs.mkdtempSync(path.join(os.tmpdir(),'k365-stable-stash-'));
 try {
  fs.mkdirSync(path.join(dir,'assets'),{recursive:true});
  const run=(version,clean=false)=>{
   const source=`dir,stash,version,clean=ARGV; previous=AssetRelease.previous_revisions(dir); if clean=='yes'; AssetRelease.stash_previous_releases(dir,stash,previous); FileUtils.rm_rf(File.join(dir,'assets','releases')); previous=AssetRelease.restore_previous_releases(dir,stash,previous); end; File.write(File.join(dir,'assets','app.js'),version); puts AssetRelease.publish(dir,previous:previous).to_json`;
   const result=spawnSync(ruby,['-r',path.join(root,'lib/asset_release.rb'),'-e',source,dir,stash,version,clean?'yes':'no'],{encoding:'utf8'});
   assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
  };
  const first=run('first'),second=run('second'),third=run('third');
  const expected=[third.revision,second.revision,first.revision];
  for(let n=0;n<3;n++)assert.deepEqual(run('third',true).retained_revisions,expected);
  const fourth=run('fourth',true);
  assert.deepEqual(fourth.retained_revisions,[fourth.revision,third.revision,second.revision]);
  assert.equal(fs.existsSync(path.join(dir,'assets/releases',first.revision)),false);
 } finally {fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(stash,{recursive:true,force:true});}
});

test('retired browser runtimes keep their own modules, styles, data and fonts without copying share records',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'k365-runtime-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const dir=path.join(tmp,'public'),stash=path.join(tmp,'old');
 const [live,old,broken,hardcoded,stale,older,edge,between,expired]='abcdef012'.split('').map(c=>c.repeat(20));
 const runtime=id=>path.join(dir,'assets/releases',id);
 const write=(file,content)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content)};
 write(path.join(runtime(live),'app.js'),'// active');
 for(const id of [live,old,broken,hardcoded,stale,older,edge,between,expired]){
  const copy=(p,v)=>write(path.join(stash,id,p),v);
  copy('app.js','import "./helper.js";');
  if(id!==broken)copy('helper.js','export default "'+id+'";');
  copy('app.css','body{font-weight:400}');
  copy('fonts/Lato.woff2',Buffer.from([0,1,2,3]));
  copy('data/calendar.json','{}');
  copy('sharing/records/preview.json','{}');
  if(id===hardcoded)copy('viewer.js','fetch("/assets/releases/'+id+'/sharing/records/preview.json");');
 }
 const source=`dir,stash,active,*versions=ARGV
  manifest={'retained_revisions'=>[active]}
  AssetRelease.keep_older_runtimes(dir,stash,versions,manifest)
  retained=AssetRelease.previous_revisions(dir,'runtime_revisions')
  backup=File.join(dir,'backup')
  FileUtils.mkdir_p(backup)
  AssetRelease.stash_previous_releases(dir,backup,retained)
  puts JSON.generate([retained,Dir.children(backup).sort])`;
 const res=spawnSync(ruby,['-r',path.join(root,'lib/asset_release.rb'),'-e',source,dir,stash,live,live,old,old,broken,hardcoded,stale,older,edge,between,expired,'../unknown'],{encoding:'utf8'});
 assert.equal(res.status,0,res.stderr);
 const retained=[old,stale,older,edge,between];
 assert.deepEqual(JSON.parse(res.stdout),[retained,[...retained].sort()]);
 assert.equal(fs.readFileSync(path.join(runtime(live),'app.js'),'utf8'),'// active');
 for(const id of retained){
  for(const p of ['app.js','helper.js','app.css','fonts/Lato.woff2','data/calendar.json']){
   assert.deepEqual(fs.readFileSync(path.join(runtime(id),p)),fs.readFileSync(path.join(stash,id,p)));
  }
  assert.equal(fs.existsSync(path.join(runtime(id),'sharing/records/preview.json')),false);
 }
 for(const id of [broken,hardcoded,expired])assert.equal(fs.existsSync(runtime(id)),false);
});

test('nested editor configuration and TrueType fonts share the release graph without fingerprinting its own manifest',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'k365-editor-cache-'));
 try{
  fs.mkdirSync(path.join(dir,'assets/calendar-editor'),{recursive:true});fs.mkdirSync(path.join(dir,'assets/fonts'),{recursive:true});
  const original='fetch("/assets/calendar-editor/data.json");fetch("/assets/fonts/Inter-Regular.ttf");';
  fs.writeFileSync(path.join(dir,'assets/calendar-editor/editor.js'),original);fs.writeFileSync(path.join(dir,'assets/calendar-editor/data.json'),' {"source":"first"}');fs.writeFileSync(path.join(dir,'assets/fonts/Inter-Regular.ttf'),Buffer.from('synthetic font bytes used only for cache hashing'));
  const run=()=>{const r=spawnSync(ruby,['-r',path.join(root,'lib/asset_release.rb'),'-e','dir=ARGV.fetch(0); puts AssetRelease.publish(dir,previous:AssetRelease.previous_revisions(dir)).to_json',dir],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
  const first=run();for(const key of ['/assets/calendar-editor/data.json','/assets/fonts/Inter-Regular.ttf'])assert.ok(first.assets[key],key);
  assert.equal(first.assets['/assets/release-manifest.json'],undefined);
  const module=fs.readFileSync(path.join(dir,first.assets['/assets/calendar-editor/editor.js'].url),'utf8');assert.ok(module.includes(first.assets['/assets/calendar-editor/data.json'].url));assert.ok(module.includes(first.assets['/assets/fonts/Inter-Regular.ttf'].url));
  fs.writeFileSync(path.join(dir,'assets/calendar-editor/editor.js'),original);assert.equal(run().revision,first.revision,'the generated manifest cannot change its own fingerprint');
  fs.writeFileSync(path.join(dir,'assets/calendar-editor/editor.js'),original);fs.writeFileSync(path.join(dir,'assets/calendar-editor/data.json'),' {"source":"updated"}');assert.notEqual(run().revision,first.revision,'nested configuration changes invalidate its dependent release');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('each current root and fingerprinted application asset matches exactly one cache lifetime rule',()=>{
 const publicDir=path.join(root,'public'),manifest=JSON.parse(fs.readFileSync(path.join(publicDir,'assets/release-manifest.json')));const rules=[];let current;
 for(const line of fs.readFileSync(path.join(publicDir,'_headers'),'utf8').split('\n')){
  if(line.startsWith('/')){current={pattern:line,policies:[]};rules.push(current);}else if(line.trim().startsWith('Cache-Control:'))current.policies.push(line.trim());
 }
 const compile=pattern=>new RegExp('^'+pattern.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*').replace(/:[a-zA-Z][\w-]*/g,'[^/]+')+'$');
 const policies=rules.filter(r=>r.policies.length).map(r=>({...r,regex:compile(r.pattern)}));
 const urls=[...Object.keys(manifest.assets),...Object.values(manifest.assets).map(a=>a.url),'/', '/2028/vasaris/','/menulio-kalendorius/2028/vasaris/','/404.html','/assets/release-manifest.json','/sitemap.xml'];
 for(const url of urls){const matches=policies.filter(r=>r.regex.test(url)).flatMap(r=>r.policies);assert.equal(matches.length,1,url+' matched '+JSON.stringify(matches));
  if(url.startsWith('/assets/data/'))assert.deepEqual(matches,['Cache-Control: public, no-cache, max-age=0, must-revalidate'],url);
 }
});

test('retired entry points retain their exact original modules through a release', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k365-historical-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const expected = {
    'df2f6c56de91b8e2e31d/lunar/lunar-loader.js': '65494ac73ae156a28a2859d5fab0dcf09ef83556a88e38e1d417b845acf62cb6',
    'df2f6c56de91b8e2e31d/lunar/lunar.js': 'd9c5a2d6be9593a6ebfbafce84ed174205a2b5bfd0c6835784837b237b2720d2',
    'df2f6c56de91b8e2e31d/lunar/lunar-engine.js': '11911f149b374ed98e23ac6ca59d25cbf8f332550b95efad94b60394063e118e',
    'df2f6c56de91b8e2e31d/lunar/astronomy-engine.js': '048b9173939be29b7e02c01e927754789cf36210d7eb2374a57c9ab444cdab15',
    'a205ee4b81b9e5bee79e/shell/site-shell.js': 'ab10cf7380bcceca9c1406b9f20c60f963bb8d0d4aba6c3c51a88b57f63c7e6f',
  };
  fs.mkdirSync(path.join(dir, 'assets'));
  const original = path.join(root, 'public/assets/releases');
  const copies = path.join(dir, 'assets/releases');
  const check = (folder) => {
    for (const [name, hash] of Object.entries(expected)) {
      assert.equal(sha(fs.readFileSync(path.join(folder, name))), hash, name);
    }
  };
  check(original);
  const run = spawnSync(ruby, ['-r', path.join(root, 'lib/asset_release.rb'), '-e', [
    "source, dir, stash = ARGV",
    "AssetRelease.stash_previous_releases(source, stash, [])",
    "manifest = AssetRelease.publish(dir)",
    "AssetRelease.keep_older_runtimes(dir, stash, [], manifest)",
    "AssetRelease::ARCHIVED_MODULES.map { |name| name.split('/').first }.uniq.each do |id|",
    "  abort 'Broken archive' unless AssetRelease.complete_module_tree?(File.join(dir, 'assets/releases', id), dir)",
    "end"
  ].join('\n'), path.join(root, 'public'), dir, path.join(dir, 'stash')], {encoding:'utf8'});
  assert.equal(run.status, 0, run.stderr);
  check(copies);
});
