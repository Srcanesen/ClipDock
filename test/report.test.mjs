import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Diagnostics, buildReport, sendReport, causeOf} from '../dist/report.js';

const system = {version:'0.4.0', resolve:'21.1', connected:true, os:'macOS', release:'26.2', tools:{ffmpeg:'8.0', Deno:'2.4.1'}};
const request = {note:'I clicked Retry.', include:false, query:'night train', url:'https://youtu.be/DemoClip001?token=PRIVATE', step:'download', error:'Connection timed out'};
const hostile = [
  'C:\\Users\\İpek PRIVATE\\My Movie.mov', '\\\\PRIVATE\\Δίσκος\\film.mp4',
  '/Volumes/PRIVATE name/İpek/foo', '~/PRIVATE/clip', '/Users/和 PRIVATE/clip',
  'Bearer PRIVATE', 'Authorization: Basic PRIVATE', 'access_token=PRIVATE',
  '{"apiKey":"PRIVATE"}', '{"path":"C:\\\\PRIVATE\\\\Movie.mov"}',
  'PRIVATE_fakeStockKey0123456789', 'https://example.org/PRIVATE?key=abc',
  'secret: PRIVATE', 'project=PRIVATE', 'PRIVATE.mp4', 'username: PRIVATE',
];
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'report-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'errors.json');
}
test('hostile fields never reach storage, selected failure, or exported diagnostics', t => {
  const file = fixture(t), log = new Diagnostics(file);
  for (const value of hostile.flatMap(x => [x,encodeURIComponent(x),encodeURIComponent(encodeURIComponent(x))])) {
    log.record('stock', new Error(value));
    assert.doesNotMatch(readFileSync(file,'utf8'), /PRIVATE|İpek/);
    for (const include of [false,true]) {
      const report = buildReport({...request,include,error:value,url:value},system,log.recent());
      assert.match(report,/ClipDock 0\.4\.0/);
      assert.doesNotMatch(report,/PRIVATE|İpek/,value);
    }
  }
});
test('context is explicit, canonical and absent by default', () => {
  const report = buildReport(request,system,[]);
  assert.match(report,/I clicked Retry\./);
  assert.match(report,/Resolve 21\.1 \(connected\).*macOS 26\.2/);
  assert.match(report,/ffmpeg 8\.0.*Deno 2\.4\.1/);
  assert.match(report,/download.*timed out/i);
  assert.doesNotMatch(report,/night train|DemoClip001/);
  const full = buildReport({...request,include:true},system,[]);
  assert.match(full,/Video: https:\/\/youtu.be\/DemoClip001\nSearch: night train/);
  assert.doesNotMatch(full,/PRIVATE/);
  assert.throws(()=>buildReport({...request,note:'x'.repeat(2001)},system,[]));
  assert.throws(()=>buildReport({...request,include:'false'},system,[]));
});
test('errors survive restart, stay bounded and ignore tampering and disk failures', t => {
  const file = fixture(t), log = new Diagnostics(file);
  for(let i=0;i<32;i++) log.record('convert',new Error('ffmpeg exited with code 8'));
  const saved = new Diagnostics(file).recent();
  assert.equal(saved.length,30);
  assert.match(saved[0],/\d\d:\d\d:\d\d.*convert.*ffmpeg.*8/);
  writeFileSync(file,JSON.stringify(['PRIVATE']));
  assert.deepEqual(new Diagnostics(file).recent(),[]);
  const broken = new Diagnostics(join(file,'no'));
  broken.record('History',new Error('ENOENT'));
  assert.match(broken.recent()[0],/History.*ENOENT/);
  assert.equal(causeOf('HTTP Error 403: PRIVATE'),'HTTP 403');
});
test('only a verified copy opens the fixed issue page, never carrying user text', async () => {
  const calls = [];
  const open = async url => { calls.push(url); };
  const clipboard = {writeText(value){this.value=value;},readText(){return this.value;}};
  assert.equal(await sendReport('PRIVATE',false,clipboard,open),'copied');
  assert.equal(clipboard.value,'PRIVATE');
  assert.equal(calls.length,0);
  assert.equal(await sendReport('PRIVATE',true,clipboard,open),'opened');
  const url = new URL(calls[0]);
  assert.equal(url.origin+url.pathname,'https://github.com/Srcanesen/ClipDock/issues/new');
  assert.match(url.searchParams.get('body'),/paste/i);
  assert.doesNotMatch(url.href,/PRIVATE/);
  assert.equal(await sendReport('PRIVATE',true,clipboard,async()=>{throw Error();}),'failed');
  clipboard.readText=()=>'';
  assert.equal(await sendReport('PRIVATE',true,clipboard,open),'copy-failed');
  assert.equal(calls.length,1);
});

test('trusted IPC reports real failures and rejects invalid input before external actions', async t => {
  const {mainFixture} = await import('./helpers/files-main.mjs');
  const f = await mainFixture(t);
  f.controls.status = async () => ({project:{name:'PRIVATE'}});
  await f.invoke('getStatus');
  await f.invoke('rendererError','TypeError: PRIVATE');
  await assert.rejects(f.invoke('rendererError','x'.repeat(2001)));
  await assert.rejects(f.invoke('sendReport','https://example.org',true));
  await assert.rejects(f.invoke('searchYoutube','',1));
  const preview = await f.invoke('previewReport',request);
  assert.match(preview,/renderer · TypeError/);
  assert.match(preview,/search · /);
  assert.doesNotMatch(preview,/PRIVATE/);
});

test('dialog preserves the draft, resets consent and sends only the preview on click', async () => {
  const {createHarness} = await import('./helpers/renderer-harness.mjs');
  const {createFakeDom} = await import('./helpers/fake-dom.mjs');
  const h = createHarness(), {makeElement} = createFakeDom();
  const el = name => h.elements.get('report-'+name);
  for (const id of ['settings','dialog','note','include','preview','length','title','problem','copy','open','edit','again','done','close','form','result','copied','opened','failed','retry']) {
    h.elements.set('report-'+id,makeElement('button','report-'+id));
  }
  el('dialog').showModal = () => { el('dialog').open=true; };
  el('dialog').close = () => { el('dialog').open=false; el('dialog').listeners.close(); };
  const sent=[];
  h.api.previewReport = async input => 'Preview '+input.note+(input.include?' link':'');
  h.api.sendReport = async (text,open) => {sent.push([text,open]); return 'opened';};
  await h.fireReady();
  el('settings').click(); await h.flush();
  assert.equal(el('dialog').open,true);
  el('note').value='Retry'; el('note').listeners.input();
  el('include').checked=true; el('include').listeners.change(); await h.flush();
  assert.equal(el('preview').textContent,'Preview Retry link');
  el('close').click(); el('settings').click(); await h.flush();
  assert.equal(el('preview').textContent,'Preview Retry');
  assert.deepEqual(sent,[]);
  el('open').click(); await h.flush();
  assert.deepEqual(sent,[['Preview Retry',true]]);
  assert.equal(el('title').textContent,'Report copied · GitHub opened');
  assert.equal(el('opened').hidden,false);
  let focused='';
  el('again').focus=()=>{focused='again';};
  el('again').click(); await h.flush(); assert.equal(focused,'again');
  focused=''; h.api.sendReport=async()=> 'copy-failed';
  el('again').click(); await h.flush(); assert.equal(focused,'again');
});

test('multiline credentials, file names and known private names are withheld', () => {
  for (const note of ['Authorization:\n PRIVATE', 'İpek', '影片.PRIVATE', 'project: PRIVATE', 'token\nPRIVATE', 'PRIVATE.mov']) {
    const text=buildReport({...request,error:note,include:true},{...system,privateNames:['İpek']},[]);
    assert.match(text,/ClipDock 0\.4\.0/);
    assert.doesNotMatch(text,/PRIVATE|İpek/);
  }
});

test('opted-in social links lose account names, secrets and tracking parameters', () => {
  const text=buildReport({...request,include:true,url:'https://x.com/PRIVATE/status/1234567890?auth=PRIVATE'},system,[]);
  assert.match(text,/Video: https:\/\/x.com\/i\/status\/1234567890/);
  assert.doesNotMatch(text,/PRIVATE/);
});

test('provider, transfer, History and settings failures reach the same main store', async t => {
  const {mainFixture} = await import('./helpers/files-main.mjs');
  const f = await mainFixture(t);
  for (const worker of f.workers) worker.metadata = async () => {throw Error('HTTP 503');};
  for (const name of ['loadSocial','loadPinterest','loadPexels','downloadYoutube','setPexelsKey']) {
    await assert.rejects(async()=>f.invoke(name,null),name);
  }
  await f.invoke('historyReveal','missing');
  await f.invoke('importToMediaPool','missing','active');
  const text = await f.invoke('previewReport',{...request,error:''});
  for(const step of ['social','Pinterest','stock','download','settings','History','add to Resolve']) assert.ok(text.includes('  '+step+' · '),text);
});

test('main monitor records one safe cause after reload without swallowing the exception', t => {
  const before = new Set(process.listeners('uncaughtExceptionMonitor'));
  return import('../dist/report.js').then(({monitorMainErrors}) => {
    const file = fixture(t), log = new Diagnostics(file, () => ['PRIVATE']);
    monitorMainErrors(log);
    monitorMainErrors(log);
    const added = process.listeners('uncaughtExceptionMonitor').filter(fn=>!before.has(fn));
    assert.equal(added.length,1);
    added[0](new TypeError('PRIVATE /Users/PRIVATE/clip.mov'),'uncaughtException');
    assert.match(log.recent()[0],/main · TypeError/);
    assert.doesNotMatch(readFileSync(file,'utf8'),/PRIVATE/);
    process.off('uncaughtExceptionMonitor',added[0]);
  });
});

test('normal notes stay exactly as written, including punctuation and other languages', () => {
  for (const note of [
    'The Add key does nothing', 'The download stopped unexpectedly during initialization.', 'I checked interoperability twice.', 'Retry failed at 0:42.', 'I can’t add it to Resolve.',
    "I didn't press Stop.", 'The file: it never appeared.', 'Is 21.1 supported?',
    'Bağlantı kesildi, tekrar denedim.', 'Klip %42’de durdu.', "Resolve’a ekle düğmesi çalışmıyor.",
    'Dosyayı açınca görüntü gelmedi.', 'Yükleme 1.5 saniye sürdü.', '追加できません。', 'لم تكتمل العملية.',
    '  I pressed Enter.\nThen it closed.  ', 'I pressed the keyboard shortcut twice.',
  ]) assert.equal(buildReport({...request,note},system,[]).split('\n\n')[0],note);
  assert.match(buildReport({...request,note:'it failed at 0:42 in clip.mp4'},system,[]),/^it failed at 0:42 in clip\.mp4/);
});

const failures = [
  ['yt-dlp', 'download', 1, 'WARNING: retrying\nERROR: [youtube] Ab3defGhi_9: unable to download video data: HTTP Error 403: Forbidden https://cdn.example/PRIVATE?sig=SECRET\nERROR: fragment 7 not found', ['unable to download video data','HTTP 403','Forbidden','fragment 7']],
  ['gallery-dl', 'Pinterest', 4, '[pinterest][error] HttpError: 429 Too Many Requests for pin 987654321098765432 "PRIVATE board" Cookie: sid=PRIVATE; session=SECRET', ['HttpError','429 Too Many Requests']],
  ['ffmpeg', 'convert', 8, '[in#0 @ 0x123456789abc] Error opening input file C:\\Users\\İpek\\PRIVATE Film\\Özel Video.mov: Invalid data found when processing input', ['Error opening input file','Invalid data found']],
  ['ffmpeg', 'convert', 1, "ERROR: Could not open '/Volumes/PRIVATE Film/İpek/Özel Video.mov': Permission denied", ['Could not open','Permission denied']],
  ['gallery-dl','Pinterest',1,'[pinterest][error] Unable to write \\\\PRIVATE server\\share name\\Özel Video.jpg: Access is denied', ['Unable to write','Access is denied']],
];
for (const [tool,step,exit,stderr,useful] of failures) test(tool+' keeps useful stderr safely: '+useful[0],t=>{
  const file=fixture(t), log=new Diagnostics(file);
  log.recordTool(step,tool,exit,stderr);
  const saved=readFileSync(file,'utf8');
  const report=buildReport({...request,error:stderr},system,new Diagnostics(file).recent());
  for(const text of [saved,report]) {
    assert.doesNotMatch(text,/PRIVATE|SECRET|Ab3defGhi_9|987654321098765432|İpek|Özel|cdn\.example/);
    for(const word of [tool,'exit '+exit,...useful]) assert.ok(text.includes(word),text);
  }
});

test('part redaction keeps surrounding technical detail on disk and during export',t=>{
  const file=fixture(t), log=new Diagnostics(file,()=>['Ali','Final Cut','Sıra 2','Night train','Blue Room','PRIVATE']);
  for(const secret of ['api_key=SECRET','Authorization: Bearer SECRET','Basic SECRET','Cookie: sid=SECRET; abc=SECRET','--password SECRET','access_token: SECRET','private@example.org','Ab3defGhi_9','987654321098765432','fakeStock_0123456789abcdefgh','“SECRET film”','{"token":"SECRET"}','%252FUsers%252FSECRET%252FClip.mov','~/SECRET Folder/movie.mkv','/tmp/SECRET/movie.mov','C:\\Users\\SECRET Name\\movie.mp4','/Volumes/SECRET Disk/Clip.mov','Ali','Final Cut','Sıra 2','Night train','Blue Room']) {
    const error='Invalid codec: '+secret+'; retry aborted';
    log.record('download', new Error(error));
    for(const text of [log.recent()[0],buildReport({...request,error}, {...system,privateNames:['Ali','Final Cut','Sıra 2','Night train','Blue Room']},log.recent())]) {
      assert.match(text,/Invalid codec.*retry aborted/s);
      assert.doesNotMatch(text,/SECRET|example.org|Ab3defGhi_9|987654321098765432|fakeStock|\bAli\b|Final Cut|Sıra 2|Night train|Blue Room/i,secret);
    }
  }
  assert.match(buildReport({...request,note:'Alice saw Ali fail.'},{...system,sensitive:['Ali']},[]),/^Alice saw \[name\] fail\./);
  assert.match(buildReport(request,{...system,privateNames:['PRIVATE']},['TypeError: PRIVATE invalid codec']),/TypeError: \[name\] invalid codec/);
});

test('exception frames show built files only and entries have dates and bounds',t=>{
  const file=fixture(t), log=new Diagnostics(file);
  for(let i=0;i<34;i++) log.record('main',new Error('failed attempt '+i+' '+('資料 '.repeat(600))));
  const error=new TypeError('Cannot read properties of undefined');
  error.stack=error.toString()+'\n    at run (file:///Users/PRIVATE/renderer.js:71:9)\n    at C:\\PRIVATE\\main.js:23:2\n    at handle (/Volumes/PRIVATE/transfer.js:41:7)\n    at /PRIVATE/PRIVATE.js:55:2';
  log.record('main',error);
  const saved=new Diagnostics(file).recent();
  assert.equal(saved.length,30);
  assert.match(saved[0],/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d  main · TypeError.*Cannot read properties.*renderer.js:71:9.*main.js:23:2.*transfer.js:41:7/);
  assert.match(saved[1],/attempt 33/);
  assert.doesNotMatch(readFileSync(file,'utf8'),/PRIVATE/);
  assert.ok(readFileSync(file).length<=32768);
  assert.ok(saved.every(row=>row.length<=340));
  const report=buildReport(request,system,saved);
  assert.match(report,/renderer.js:71:9/);
});

test('failed clip options are allowlisted, with no titles',()=>{
  const clip={source:'youtube',quality:'1080p',profile:'fast',trim:true,audio:false,action:'import',title:'PRIVATE'};
  const text=buildReport({...request,clip},system,[]);
  assert.match(text,/YouTube · 1080p · Fast · Trim: yes · Audio only: no · Add to Media Pool/);
  assert.doesNotMatch(text,/PRIVATE/);
  assert.throws(()=>buildReport({...request,clip:{...clip,quality:'PRIVATE'}},system,[]));
});

test('worker errors preserve local yt-dlp diagnostics and send exit details to the redactor',async t=>{
  const {EventEmitter}=await import('node:events');
  const {YtdlpWorker}=await import('../dist/ytdlp.js');
  const {GalleryDlWorker}=await import('../dist/gallerydl.js');
  const {createMediaPrep}=await import('../dist/media-prep.js');
  const root=mkdtempSync(join(tmpdir(),'report-workers-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const events=[];
  const diagnostic=(...args)=>events.push(args);
  const spawn=()=>{
    const child=Object.assign(new EventEmitter(),{stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){}});
    queueMicrotask(()=>{child.stderr.emit('data','ERROR: signature extraction failed https://example.org/PRIVATE');child.emit('close',7);});
    return child;
  };
  const options={sessionDir:join(root,'youtube'),ffmpegPath:'/fake/ffmpeg',ffprobePath:'/fake/ffprobe',diagnostic};
  const yt=new YtdlpWorker('/fake/yt-dlp',spawn,undefined,options);
  const pin=new GalleryDlWorker('/fake/gallery-dl',spawn,{...options,sessionDir:join(root,'pinterest')});
  const prep=createMediaPrep({...options,spawn});
  t.after(()=>Promise.all([yt.dispose(),pin.dispose(),prep.dispose()]));
  await assert.rejects(yt.metadata('https://youtu.be/Ab3defGhi_9'));
  assert.match(readFileSync(join(root,'youtube','clipdock.log'),'utf8'),/metadata failed code=7: ERROR: signature extraction failed \[url\]/);
  await assert.rejects(pin.search('forest',1));
  const inputPath=join(root,'movie.mp4');writeFileSync(inputPath,'abc');
  await assert.rejects(prep.prepare({jobId:'job',inputPath,allowedRoot:root,profile:'fast',emit(){}}));
  assert.deepEqual(events.map(([step,tool,code])=>[step,tool,code]),[['search','yt-dlp',7],['Pinterest','gallery-dl',7],['convert','ffprobe',7]]);
  assert.ok(events.every(event=>event[3].includes('signature extraction failed')));
});

test('unexpected renderer failures cross trusted IPC with stack locations and without private data', async t=>{
  const {createHarness}=await import('./helpers/renderer-harness.mjs');
  const {mainFixture}=await import('./helpers/files-main.mjs');
  const f=await mainFixture(t), h=createHarness();
  f.controls.status=async()=>({project:{name:'Blue Room'},timeline:{name:'My Cut'}});
  await f.invoke('getStatus');
  const search=f.workers.find(w=>w.initialRoot.endsWith('youtube-search'));
  search.search=async()=>({results:[{title:'Secret Film'}]});
  await f.invoke('searchYoutube','night train',1);
  const requests=[];
  h.api.rendererError=(...args)=>{const pending=f.invoke('rendererError',...args);requests.push(pending);return pending;};
  const error=new TypeError('Failed to render Blue Room My Cut Secret Film night train');
  error.stack=error.toString()+'\n    at update (file:///Users/PRIVATE/renderer.js:123:7)';
  for(const listen of h.windowListeners.error) listen({error});
  await Promise.all(requests);
  const text=await f.invoke('previewReport',request);
  assert.match(text,/renderer · TypeError: Failed to render .*renderer.js:123:7/);
  assert.doesNotMatch(text,/Blue Room|My Cut|Secret Film|night train|PRIVATE/);
  await assert.rejects(f.invoke('rendererError','test','x'.repeat(8193)));
});

test('redaction handles spaced headers, encoded paths, IDs and known file names without swallowing the cause',()=>{
  const samples=[
    '/Users/John, Jr/hiddenValue File/movie.mp4', 'https://example.com/watch?tags=1,hiddenValue',
    'https%3A%2F%2Fexample.com%2Fshort%2520hiddenValue', 'client_secret=hiddenValue', '--api-key=hiddenValue',
    'Authorization Bearer hiddenValue', 'X-Api-Key hiddenValue', 'Pexels API key hiddenValue', 'access_token hiddenValue',
    'Authorization: Bearer hiddenValue', 'Cookie: sid=hiddenValue; prefs=hiddenValue',
    'file:///Users/John Hidden/hiddenValue Files/movie.mp4', 'file:///Volumes/hiddenValue%20Folder/My%20Movie.mp4',
    'hiddenValue holiday.mov', '[youtube] abcdefghijk:', 'video id: abcdefghijk', 'pin_id=1234567',
    'apiKey: "hiddenValue"', 'https://example.com/?q=hiddenValue%20Folder',
    'C:\\Users\\İpek\\hiddenValue Folder\\it\'s mine.mp4', 'token=hiddenValue+12345==',
  ];
  for (const secret of samples) {
    const report=buildReport({...request,error:'Failed: '+secret+'; HTTP 403 Forbidden'}, {...system,privateNames:['hiddenValue holiday.mov']},[]);
    assert.doesNotMatch(report,/hiddenValue|abcdefghijk|1234567|Folder|Hidden|mine\.mp4/,secret);
    assert.match(report,/Failed: .*HTTP 403 Forbidden/,secret);
  }
  assert.match(buildReport({...request,note:'İndirme %20 seviyesinde durdu.'},system,[]),/^İndirme %20 seviyesinde durdu\./);
});

test('typed notes and opted-in searches preserve ordinary text and mask account data',()=>{
  const privateNames=['ClipDock','Video','Download','Ekle','night train'];
  for(const note of [
 "Klip 0:42'de durdu, anahtar düğmesi çalışmıyor.",
 "İndirme %42'de takıldı, iki kez denedim.",
 "Ses / görüntü kayıyor, ne yapmalıyım?",
 "“Ekle” düğmesine bastım ama hiçbir şey olmadı.",
 "\"Retry\" düğmesi çalışmıyor.",
 "Token ekranı açılmadı, anahtar yazamadım.",
 "The password field stays empty.",
 "The basic trim export failed twice.",
 "I used drag-and-drop and copy-paste, then full-screen.",
 "Wi-Fi bağlantım yavaş, 1080p-60fps seçtim.",
 "Pixabay'den video indiremiyorum, deniz manzarası arıyordum.",
 "Önce aradım, sonra indirdim; ekran dondu. Saat 14:35'te oldu.",
 "Klibin 0:10 - 0:25 arasını kestim; 'Add at playhead' seçtim.",
 "Media Pool'a ekledim ama timeline'da görünmüyor.",
 "Cookies hatası alıyorum gibi geliyor.",
 "1/2 kalitede indi, and/or ayarı yok.",
 "Başlık: yok. Proje: yeni açtım.",
 "Uygulama kapanmıyor... Çok yavaş (3-4 dakika sürdü).",
 '4K@60fps seçince takılıyor.',
 'Saat 15.30’da 1080p@30 indirdim.',
 'Sahne_03_final_v2 adlı klip görünmüyor.',
 'MyProject-2026-final projesinde oldu.',
 'DaVinci Resolve 20.3.1 Studio kullanıyorum.',
 'Ctrl+Shift+E’ye basınca “Export” açılmıyor; iPhone15ProMax ile çektim.',
 'Proje adım Kuzey Projesi, timeline “Ana Kurgu”.',
 'Video indirilemedi, “Try again” de işe yaramadı.',
 'Aç/Kapat düğmesi -/+ ile birlikte bozuk.',
 'HTTP 403 gördüm; password is wrong yazıyordu.',
 'Klip 0:42’de durdu, anahtar düğmesi çalışmıyor.',
 'Ses / görüntü kayıyor, “Ekle” dedim.',
    'The API key does not save','The search: it never finished loading results','Download works / import fails when I press Add to timeline','Basic tasks work','Ses / görüntü kayıyor','“Ekle”',"'Add at playhead'",'full-screen','drag-and-drop','1080p-60fps','Token ekranı','ClipDock dondu','the password is hunter2x','"Retry" düğmesi çalışmıyor.']) {
    const output=buildReport({...request,note,include:true},{...system,privateNames},[]);
    assert.equal(output.split('\n\n')[0],note);
    assert.match(output,/Search: night train/);
  }
  for(const note of ['ZebraKey','foo@localhost','youtube.com/@Zebra','instagram.com/Zebra','youtu.be/Zebra','$HOME/Zebra','%USERPROFILE%\\Zebra','AppData\\Zebra','41234567-0f9e8d7c6b5a49382716f5e4d']) {
    assert.doesNotMatch(buildReport({...request,note},{...system,sensitive:['ZebraKey']},[]),/Zebra|foo@|0f9e8/);
  }
});

test('strict cleaner keeps technical phrases, masks paths, extractor IDs and normalized whole names',async()=>{
  const {clean}=await import('../dist/report-format.js');
  for(const text of ["Unknown encoder 'h264_nvenc'","(reading 'title')",'ffmpeg exit 3221225781','ClipDock Video Download Downloading','Basic tasks work','The API key does not save','The search: it never finished loading results','Download works / import fails when I press Add to timeline']) assert.equal(clean(text,['ClipDock','Video','Download']),text);
  assert.equal(clean('Seaside SeasideView',['Seaside']),'[name] SeasideView');
  const start=performance.now(); clean('界'.repeat(8192),[]); assert.ok(performance.now()-start<500);
});

test('cancellation, session names, built frames and whole character limits',async t=>{
  const {mainFixture}=await import('./helpers/files-main.mjs');
  const f=await mainFixture(t);
  f.controls.status=async()=>({project:{name:'First Film'},timeline:{name:'First Edit'}});
  await f.invoke('getStatus');
  f.controls.status=async()=>({project:{name:'Second Film'},timeline:null});
  await f.invoke('getStatus');
  await f.invoke('historyCancelPreparation','missing');
  await f.invoke('rendererError','First Film First Edit','at /dir/history-session.js:1:2\nat /dir/pexels.js:2:3\nat /dir/managed-root.js:3:4');
  const report=await f.invoke('previewReport',request);
  assert.doesNotMatch(report,/First Film|First Edit|Could not open file/);
  assert.match(report,/history-session.js:1:2.*pexels.js:2:3.*managed-root.js:3:4/);
  const log=new Diagnostics(fixture(t));
  const {ProviderJobCancelledError}=await import('../dist/provider-job.js');
  await assert.rejects(log.observe('download',()=>{throw new ProviderJobCancelledError('Download stopped.');}));
  assert.deepEqual(log.recent(),[]);
  log.record('main','a '.repeat(149)+'a😀');
  assert.ok(log.recent()[0].isWellFormed());
});

for(const reason of ["Unknown encoder 'h264_nvenc'\nError opening output file /Users/x/Zebra/a.mov",'Operation not permitted','No space left on device','Unexpected muxer response']) test('conversion keeps the cause without the banner: '+reason,async t=>{
  const {EventEmitter}=await import('node:events');
  const {createMediaPrep}=await import('../dist/media-prep.js');
  const file=fixture(t), log=new Diagnostics(file);
  const stderr="ffmpeg version 8\nMetadata:\n ARTIST: Zebra\ncomment (eng) : failed Zebra\n user/comment : Error Zebra\n COMMENT: failed Zebra\n title: Zebra\n"+'configuration: Zebra'.repeat(35)+'\n'+reason;
  const spawn=()=>{
    const child=Object.assign(new EventEmitter(),{stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){}});
    queueMicrotask(()=>{child.stderr.emit('data',stderr);child.emit('close',1);});
    return child;
  };
  const prep=createMediaPrep({ffmpegPath:'/fake/ffmpeg',ffprobePath:'/fake/ffprobe',spawn,diagnostic:log.recordTool});
  t.after(()=>prep.dispose());
  const root=join(file,'..'),inputPath=join(root,'movie.mp4');writeFileSync(inputPath,'abc');
  await assert.rejects(log.observe('convert',()=>prep.prepare({jobId:'job',inputPath,allowedRoot:root,profile:'fast',emit(){}})));
  assert.equal(log.recent().length,1);
  assert.ok(log.recent()[0].includes('exit 1 · '+reason.split('\n')[0]),log.recent()[0]);
  assert.doesNotMatch(readFileSync(file,'utf8'),/Zebra|ARTIST|COMMENT|Open failed/);
});

test('fixed product messages and all shipped stack locations survive diagnostics',async t=>{
  const {clean}=await import('../dist/report-format.js');
  const {readdirSync}=await import('node:fs');
  const messages=await import('../dist/messages.js');
  for(const message of Object.values(messages)) if(typeof message==='string') assert.equal(clean(message,[]),message);
  const log=new Diagnostics(fixture(t));
  const scripts=readdirSync(new URL('../dist/',import.meta.url),{recursive:true}).filter(file=>file.endsWith('.js'));
  assert.ok(scripts.length>30);
  for(const script of scripts) {
    log.record('main','Error: crash','at /dir/'+script+':1:2');
    assert.ok(log.recent()[0].includes(script.split('/').pop()+':1:2'),script);
  }
});

test('failed partial diagnostic writes leave no temporary files',async t=>{
  const fs=(await import('node:fs')).default;
  const file=fixture(t), log=new Diagnostics(file);
  const write=t.mock.method(fs,'writeFileSync',(target)=>{
    writeFileSync(target,'partial');
    throw new Error('ENOSPC');
  });
  log.record('main','Unexpected exception');
  write.mock.restore();
  assert.equal(write.mock.callCount(),1);
  assert.deepEqual(fs.readdirSync(join(file,'..')),[]);
});

test('History project names stay private after switching to another project',async t=>{
  const {mainFixture}=await import('./helpers/files-main.mjs');
  const f=await mainFixture(t);
  f.controls.history.list=()=>[{id:'old',project:'Zebra Client',title:'Zebra Movie'}];
  await f.invoke('historyList');
  await f.invoke('rendererError','Could not load Zebra Client or Zebra Movie.');
  const text=await f.invoke('previewReport',request);
  assert.match(text,/Could not load/);
  assert.doesNotMatch(text,/Zebra/);
});

// Diagnostic text must retain its cause after storage, restart and export.
// Each case gives a label, raw text, forbidden parts and optional required parts.
const account=['dkaraca','/Users/dkaraca','/Volumes/Arsiv/ClipDock','FAKEstockKey99887766554433221100'];
const diagnosticCases=[
 ['quoted tmp path',"EACCES: permission denied, open '/private/var/folders/ab/T/Gece Çekimi/nokta.prproj'",['Gece','nokta']],
 ['app folder spaces','spawn /Applications/Kurgu Araçlarım/ffmpeg ENOENT',['Araçlarım']],
 ['win long prefix','\\\\?\\D:\\Proje Arşivi\\Sahne 4\\a.mxf missing',['Arşivi','Sahne']],
 ['unc forward','//stüdyo-nas/paylaşım/Mart Düğünü/klip unreachable',['stüdyo','Düğünü']],
 ['json unicode slash','{"file":"\\u002fUsers\\u002fdkaraca\\u002fTatilPlani"}',['dkaraca','TatilPlani']],
 ['angle bracket folder','cannot read /Users/dkaraca/Kurgu <v2>/Mavi Yelken/x',['dkaraca','Mavi','Yelken']],
 ['quote in folder','cannot read /Users/dkaraca/"Final" Kesim/Mavi Yelken',['dkaraca','Mavi','Kesim']],
 ['apostrophe file .part',"unable to open for writing: 'Ayşe'nin Doğum Günü.f137.mp4.part'",['Doğum','Günü','Ayşe']],
 ['unknown media ext','Could not copy Bayram Ziyareti (final).braw',['Bayram','Ziyareti']],
 ['two quoted win paths',"rename 'C:\\Users\\dkaraca\\Gelin' -> 'C:\\Users\\dkaraca\\Gelin Alma'",['dkaraca','Gelin','Alma']],
 ['digest auth','Proxy-Authorization: Digest username="dkaraca", nonce="7f3kQp9z"',['dkaraca','7f3kQp9z']],
 ['access token json','{"access_token":"ya29.a0AfH6SMBx_Qq7"}',['a0AfH6SMBx']],
 ['goog api key','X-Goog-Api-Key: AIzaSyD-made-up-9x8w7v6u5t4s3r2q1p',['9x8w7v6u']],
 ['client id','Authorization failed for Client-ID 9f8e7d6c5b4a3210',['9f8e7d6c']],
 ['set-cookie','Set-Cookie: PREF=f6=40000000&tz=Europe.Istanbul; path=/',['40000000','Istanbul']],
 ['plus address','mail=deniz.karaca+kurgu@posta.örnek.com.tr',['deniz','karaca','örnek']],
 ['googlevideo no scheme','rr4---sn-u0g3.googlevideo.com/videoplayback?sig=AbC123&ip=10.0.0.5 refused',['googlevideo','10.0.0.5','AbC123']],
 ['pexels no scheme','pexels.com/video/sahil-yuruyusu-1234567/ returned 404',['sahil-yuruyusu','pexels.com/']],
 ['pixabay user page','pixabay.com/users/dkar-99887/ not found',['dkar-99887','pixabay.com/']],
 ['pin.it short','pin.it/4Kx9abcQ redirect failed',['4Kx9abcQ','pin.it/']],
 ['fb.watch short','fb.watch/qWeRtY12/ unsupported',['qWeRtY12','fb.watch/']],
 ['music subdomain','music.youtube.com/watch?v=Zz9_yy8XxWw blocked',['Zz9_yy8XxWw','youtube.com/']],
 ['gallerydl board','[pinterest][error] NotFoundError: Requested board could not be found (denizk/yaz-tarifleri)',['denizk','yaz-tarifleri']],
 ['encoded username param','404 for /resource/BoardResource/get/?data=%7B%22username%22%3A%22denizk%22%7D',['denizk']],
 ['vimeo user','[vimeo] denizk: Unable to download webpage',['denizk']],
 ['known name NFD','Cannot open timeline '+'Şölen Kurgusu'.normalize('NFD'),['Kurgusu']],
 ['known name underscore','Kuzey_Projesi.drp is locked',['Kuzey','Projesi']],
 ['known name upper','KUZEY PROJESİ not saved',['KUZEY','PROJES']],
 ['download root child','No space left on /Volumes/Arsiv/ClipDock/Mavi Yelken',['Arsiv','Mavi']],
 ['stock key bare','key FAKEstockKey99887766554433221100 rejected',['FAKEstockKey']],
 ['search url encoded','results?search_query=gece+u%C3%A7u%C5%9Fu returned 429',['gece','uçuşu']],
  ['double quote folder','/Users/x/"Final" Kesim/Mavi Yelken',['Kesim','Mavi','Yelken']],
  ['board','[pinterest] Requested board (user/board)',['user/board']],
  ...['braw','r3d','mxf','m4v','m2ts','dng','exr','aiff','tiff','mov','mts'].map(ext=>['media file','Error opening input Zebra Client.'+ext,['Zebra','Client'],['Error opening input']]),
  ...['Audio','Media','Master','Edit','Export','Original','Music','Footage'].map(word=>['common bin',word+' failed',[],[word+' failed'],[word]]),

 ['mac path','open failed /Users/mkaya/Movies/gizli klasor/a.mp4',['mkaya','gizli']],
 ['path spaces no ext','cannot read /Users/mkaya/My Secret Folder/Deep Plan',['mkaya','Secret','Plan']],
 ['win path','write failed C:\\Users\\Mehmet Kaya\\Videos\\tatil plan\\x.mov',['Mehmet','Kaya','tatil']],
 ['win fwd slash','C:/Users/mkaya/AppData/secretdir',['mkaya','secretdir']],
 ['UNC','\\\\NAS-EV\\arsiv\\Dugun Videosu\\b.mp4',['NAS-EV','arsiv','Dugun']],
 ['url-encoded path','file %2FUsers%2Fmkaya%2FDesktop%2Fgizli%20is.mp4 missing',['mkaya','gizli']],
 ['double encoded','%252FUsers%252Fmkaya%252Fgizli',['mkaya','gizli']],
 ['json mac','{"path":"\\/Users\\/mkaya\\/gizli dosya.mp4","code":1}',['mkaya','gizli']],
 ['json win','{"path":"C:\\\\Users\\\\mkaya\\\\gizli.mp4"}',['mkaya','gizli']],
 ['file url','file:///Users/mkaya/gizli%20is/a.mp4',['mkaya','gizli']],
 ['semicolon in folder','cannot open /Users/mkaya/a;b/gizliklasor',['mkaya','gizliklasor']],
 ['colon-space in folder','cannot open /Users/mkaya/Kurgu: gizliklasor/son',['mkaya','gizliklasor']],
 ['ext-like folder','/Users/mkaya/Tatil.mov yedekleri/gizliplan',['mkaya','gizliplan']],
 ['relative mac path','saved to Users/mkaya/Movies/gizliklasor',['mkaya','gizliklasor']],
 ['relative win path','saved to AppData\\Roaming\\gizliklasor\\x',['gizliklasor']],
 ['bearer','Authorization: Bearer sk_live_Ab12Cd34Ef56',['Ab12Cd34']],
 ['auth header json','{"Authorization":"563492ad6f9170000100000144aa55bb66cc77dd"}',['563492ad']],
 ['api key query','GET https://pixabay.com/api/?key=12345678-abcdef0123456789abcdef012&q=kedi',['abcdef0123','kedi']],
 ['pexels key bare','rejected 563492ad6f91700001000001f7a9b2c3d4e5f60718293a4b5c6d7e8f',['563492ad']],
 ['pixabay key bare','rejected 41234567-0f9e8d7c6b5a49382716f5e4d',['0f9e8d7c']],
 ['short password','password: kedi123',['kedi123']],
 ['password is','the password is hunter2x',['hunter2x']],
 ['cookie','Cookie: SID=abc123def; HSID=zz9yy8xx7',['abc123def','zz9yy8xx7']],
 ['x-api-key','x-api-key: AbC123dEf456',['AbC123']],
 ['email','mail mehmet.kaya@example.co.uk failed',['mehmet','example']],
 ['email encoded','user=mehmet%40example.com',['mehmet','example']],
 ['email no tld','login mkaya@localhost',['mkaya@']],
 ['username alone','profile zorluk not found',['zorluk']],
 ['project','could not switch to Kuzey Projesi',['Kuzey']],
 ['timeline','timeline Ana Kurgu is locked',['Ana Kurgu']],
 ['bin','bin Ham Cekimler missing',['Ham Cekimler']],
 ['other project quoted','project "Yaz Belgeseli" not saved',['Belgeseli']],
 ['other project unquoted','Project Yaz Belgeseli could not be saved',['Belgeseli']],
 ['file name spaces','Error opening output Dugun Gunu Videomuz.mp4: Invalid argument',['Dugun','Gunu']],
 ['file name one word','Error opening DugunVideomuz.mov',['DugunVideomuz']],
 ['file name quoted',"could not import 'Dugun Gunu.mp4'",['Dugun']],
 ['file name turkish','Düğün Günü Şarkımız.mp3: No such file or directory',['Düğün','Günü']],
 ['clip title unknown','[download] Destination: Annemin Sürpriz Partisi.f137.mp4',['Annemin','Sürpriz']],
 ['link no scheme','opening youtube.com/@mehmetkayaresmi failed',['mehmetkaya']],
 ['link no scheme ig','instagram.com/mkaya_private/ not reachable',['mkaya_private','instagram.com/']],
 ['link no scheme vimeo','vimeo.com/76979871 not supported',['vimeo.com/76979871']],
 ['link scheme','https://www.youtube.com/watch?v=dQw4w9WgXcQ unavailable',['dQw4w9WgXcQ','youtube.com']],
 ['link youtu.be bare','youtu.be/dQw4w9WgXcQ unavailable',['dQw4w9WgXcQ','youtu.be/']],
 ['ig handle error','[Instagram] mkaya_private: Unable to download',['mkaya_private']],
 ['twitter handle error','[twitter] @mkaya_private: not found',['mkaya_private']],
 ['search term in tool err','ERROR: No video results for query gizli arama',['gizli arama']],
 ['home tilde path','~/Library/gizliklasor/db',['gizliklasor']],
 ['env var path','%USERPROFILE%\\Videos\\gizliklasor',['gizliklasor']],
 ['$HOME path','$HOME/Movies/gizliklasor',['gizliklasor']],
  ...["/Users/x/Kids' Zebra/Zebra Client/bad.mp4","open '/Users/x/Kids' Zebra/Zebra Client/y.json'",'/Volumes/Work: Zebra/son','/Users/x/Zebra; Client/a','/Users/x/path|Zebra/a','/Users/x/My.mov files/Zebra Client/a','[Instagram] DLabcdefGhi:','[facebook] zebra.person:','[twitter] @Zebra:','Users/x/Zebra','Error opening output Zebra Client.mp4: Invalid argument','Düğün Günü Şarkımız.mp3: No such file','ışık','Gökçe Düğün'.normalize('NFD')].map(text=>['private details',text,['Zebra','zebra','DLabcdef','ışık','Gök','Düğün']]),
  ['overlapping project','zebra and Zebra Weddings',['zebra','Zebra','Weddings'],['[name]'],['zebra','Zebra Weddings']],
  ['overlapping title','Blue Room Secret',['Blue','Room','Secret'],['[name]'],['Blue','Blue Room Secret']],
  ['account',"Requested user 'zebra_person'",['zebra_person'],['Requested user']],
  ['hardware codec',"Unknown encoder 'h264_videotoolbox'",[],["'h264_videotoolbox'"]],
  ['software codec',"Unknown decoder 'libx264'",[],["'libx264'"]],
  ['option',"Invalid option 'pixel_format'",[],["'pixel_format'"]],
  ['I/O','<root>/a.mp4: Input/output error',['a.mp4'],['Input/output error']],
  ['write','ERROR: unable to write data: <root>/youtube/j1/b.mp4: Input/output error',['youtube/j1','b.mp4'],['unable to write data','Input/output error']],
  ['space','Error writing <root>/.p/transcode.mov: No space left on device · [vost#0:0/prores_ks @ …] Terminating…',['transcode.mov'],['No space left on device','Terminating']],
  ['fragment','Postprocessing: <root>/…/b.mp4: Permission denied · ERROR: fragment 3/7 not found',['b.mp4'],['Permission denied','fragment 3/7 not found']],
  ['two lines','ERROR: <root>/a: Operation not permitted\nERROR: fragment 3/7 not found',[],['Operation not permitted','fragment 3/7 not found']],
  ...['No such file','Invalid argument','[Errno 13] Permission denied'].map(reason=>['OS error','<root>/a: '+reason+' · fragment 3/7',[],[reason,'fragment 3/7']]),
];
for(const [label,raw,forbidden,required=[],extra=[]] of diagnosticCases) {
  test('diagnostic privacy and cause: '+label+' '+raw,t=>{
    const file=fixture(t),root='/Users/Private Folder/Clips';
    const names=[root,...account,'Şölen Kurgusu','zorluk','Kuzey Projesi','Ana Kurgu','Ham Cekimler','IŞIK','Gökçe Düğün',...extra];
    const error=raw.replaceAll('<root>',root);
    const log=new Diagnostics(file,()=>names);
    log.recordTool('download','yt-dlp',1,error);
    const saved=new Diagnostics(file).recent()[0];
    const selected=buildReport({...request,error},{...system,privateNames:names},[]).split('Selected problem: ')[1];
    for(const output of [saved,selected]){
      assert.ok(output,label);
      for(const part of [...forbidden,'Private Folder']) assert.ok(!output.includes(part),label+' '+output);
      for(const part of required) assert.ok(output.includes(part),label+' '+output);
    }
  });
}

test('typed paths stop before the next words in a note',()=>{
  for(const path of ['~/Movies','~/Movies/Summer Day.mp4','~/Movies/Summer Day.braw','/Users/Ada/My Files',"'~/Summer Day'"]) {
    const note='I saved it to '+path+' and then the panel froze when I pressed Retry.';
    const report=buildReport({...request,note},{...system,sensitive:['/Users/Ada/My Files']},[]);
    assert.match(report,/^I saved it to '?\[path\]'? and then the panel froze when I pressed Retry\./);
  }
});

test('typed addresses, keys and paths preserve surrounding words',()=>{
  for(const [label,note,gone,stays] of [
 ['path then sentence','Klasör yolu /Users/dkaraca/Movies, orada dosya yok ama Finder açılıyor.',['dkaraca'],['orada dosya yok']],
 ['home path then sentence','~/Movies içine indiriyor ama History boş kalıyor.',['~/Movies'],['History boş kalıyor']],
 ['file path then sentence','/Users/dkaraca/a.mp4 açılmıyor, ikinci kez de denedim.',['dkaraca'],['ikinci kez de denedim']],
 ['win path then sentence','C:\\Users\\dkaraca\\x klasörü boş, Retry bir şey yapmıyor.',['dkaraca'],['Retry bir şey']],
 ['pexels host in note','pexels.com/video/sahil-1234567/ açılmıyor.',['sahil-1234567'],['açılmıyor']],
 ['pin.it in note','pin.it/4Kx9abcQ linkini yapıştırdım.',['4Kx9abcQ'],['yapıştırdım']],
 ['email and user in note','dkaraca kullanıcısıyım, adresim deniz@posta.example.com.',['dkaraca','deniz@'],['kullanıcısıyım']],
 ['known key in note','Anahtarım FAKEstockKey99887766554433221100 kabul edilmiyor.',['FAKEstockKey'],['kabul edilmiyor']],
    ['random key','Rejected 563492ad6f9170000100000144aa55bb66cc77dd',['563492ad'],['Rejected']],
    ['path and comma','Klasör yolu /Users/x/Movies, orada dosya yok',['Movies'],[', orada dosya yok']],
  ]) {
    const first=buildReport({...request,note},{...system,sensitive:account},[]).split('\n\n')[0];
    for(const word of gone) assert.ok(!first.includes(word),label+' '+first);
    for(const word of stays) assert.ok(first.includes(word),label+' '+first);
  }
});
