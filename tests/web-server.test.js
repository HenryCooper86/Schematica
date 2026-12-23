import test from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, writeFile, utimes, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAppServer } from '../server/index.js';
import { fetchPublicSource, isPublicAddress, publicUrl, requestPage } from '../server/web.js';

const publicDNS=async()=>[{address:'93.184.215.14',family:4}];
const page=()=>({status:200,mime:'text/plain',contentType:'text/plain; charset=utf-8',bytes:Buffer.from('Readable source')});
test('URL policy blocks local, special-use, mapped and nonstandard destinations',()=>{
  for(const address of ['127.0.0.1','10.0.0.2','100.100.100.200','169.254.169.254','172.16.0.1','192.168.1.1','0.0.0.0','198.18.0.1','224.0.0.1','255.255.255.255','::1','::','::ffff:8.8.8.8','64:ff9b::808:808','fc00::1','fe80::1','2002:7f00:1::','2001:db8::1']) assert.equal(isPublicAddress(address),false,address);
  for(const address of ['8.8.8.8','93.184.215.14','2606:4700:4700::1111']) assert.equal(isPublicAddress(address),true,address);
  for(const url of ['file:///etc/passwd','ftp://example.com','http://127.1','http://2130706433','http://0x7f000001','http://[::1]','https://user:pass@example.com','https://example.com:444','http://localhost.','http://metadata.internal']) assert.throws(()=>publicUrl(url),undefined,url);
  assert.equal(publicUrl('https://example.com:443/path?q=one#section').href,'https://example.com/path?q=one');
});
test('resolves, pins and revalidates every redirect without forwarding credentials',async()=>{
  const hosts=[], requests=[];
  const result=await fetchPublicSource('https://example.com/start',{
    lookupImpl:async host=>{hosts.push(host);return publicDNS();},
    requestImpl:async(url,address,options)=>{requests.push({url:url.href,address,options});return requests.length===1 ? {status:302,location:'https://docs.example.com/page'} : page();},
  });
  assert.deepEqual(hosts,['example.com','docs.example.com']);
  assert.equal(result.url,'https://docs.example.com/page');
  assert.equal(result.content,'Readable source');
  assert.equal(requests[1].address.address,'93.184.215.14');
  assert.ok(result.fetchedAt);
  await assert.rejects(fetchPublicSource('https://example.com',{lookupImpl:publicDNS,requestImpl:async()=>({status:302,location:'http://169.254.169.254/latest/meta-data/'})}),/public internet/);
  let calls=0;
  await assert.rejects(fetchPublicSource('https://example.com',{lookupImpl:async()=>[{address:'8.8.8.8',family:4},{address:'10.0.0.1',family:4}],requestImpl:async()=>{calls++;return page();}}),/private or reserved/);
  assert.equal(calls,0);
});
test('DNS rebinding and redirect cycles never open a private connection',async()=>{
  let lookups=0, requests=0;
  await assert.rejects(fetchPublicSource('https://example.com',{lookupImpl:async()=>[{address:lookups++ ? '127.0.0.1':'8.8.8.8',family:4}],requestImpl:async()=>{requests++;return {status:302,location:'/next'};}}),/private or reserved/);
  assert.equal(requests,1);
  requests=0;
  await assert.rejects(fetchPublicSource('https://example.com',{lookupImpl:publicDNS,requestImpl:async()=>{requests++;return {status:302,location:'/again'};}}),/too many/);
  assert.equal(requests,4);
});
test('cancellation and deadline cover DNS resolution before connecting',async()=>{
  const controller=new AbortController(); let requests=0;
  const pending=fetchPublicSource('https://example.com',{signal:controller.signal,lookupImpl:()=>new Promise(()=>{}),requestImpl:async()=>{requests++;return page();}});
  controller.abort(); await assert.rejects(pending); assert.equal(requests,0);
  // Keep the event loop alive while the unref'ed AbortSignal deadline fires.
  const keep=setTimeout(()=>{},1000);
  try { await assert.rejects(fetchPublicSource('https://example.com',{timeoutMs:5,lookupImpl:()=>new Promise(()=>{})}),/timed out/); }
  finally { clearTimeout(keep); }
});
function mockRequest({body='hello',headers={'content-type':'text/plain'},status=200,onOptions=()=>{}}={}) {
  return (url,options,callback)=>{
    onOptions(url,options);
    const req=new EventEmitter();
    req.end=()=>queueMicrotask(()=>{
      const res=new PassThrough(); res.statusCode=status; res.headers=headers;
      callback(res); if(!res.destroyed) res.end(Buffer.from(body));
    });
    return req;
  };
}
test('HTTP transport pins lookup and bounds streamed content/type/size',async()=>{
  let options;
  const result=await requestPage(new URL('https://example.com'),{address:'8.8.8.8',family:4},{requestImpl:mockRequest({onOptions:(_url,o)=>{options=o;}})});
  assert.equal(result.bytes.toString(),'hello');
  assert.equal(options.agent,false); assert.equal(options.family,4);
  assert.deepEqual(Object.keys(options.headers).sort(),['accept','accept-encoding','user-agent']);
  options.lookup('example.com',{},(error,ip,family)=>{assert.equal(error,null);assert.equal(ip,'8.8.8.8');assert.equal(family,4);});
  options.lookup('example.com',{all:true},(error,addresses)=>{assert.equal(error,null);assert.deepEqual(addresses,[{address:'8.8.8.8',family:4}]);});
  for(const fixture of [{body:'x'.repeat(11)},{headers:{'content-type':'image/png'}},{headers:{'content-type':'text/plain','content-length':'100'}},{status:401}]) {
    await assert.rejects(requestPage(new URL('https://example.com'),{address:'8.8.8.8',family:4},{maxBytes:10,requestImpl:mockRequest(fixture)}));
  }
});
test('PDF bytes are encoded for the existing browser parser',async()=>{
  const result=await fetchPublicSource('https://example.com/manual.pdf',{lookupImpl:publicDNS,requestImpl:async()=>({status:200,mime:'application/pdf',contentType:'application/pdf',bytes:Buffer.from('%PDF-1.4')})});
  assert.equal(result.encoding,'base64'); assert.equal(Buffer.from(result.content,'base64').toString(),'%PDF-1.4');
});
test('web endpoint enforces origin/method/size and forwards only the URL',async t=>{
  let seen;
  const server=createAppServer({webFetch:async(url,options)=>{seen={url,options};return {url,content:'source',contentType:'text/plain',encoding:'text'};}});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const read=(body,extra={})=>fetch(origin+'/api/web',{method:'POST',headers:{'content-type':'application/json','x-schematica-client':'1',origin,...extra},body:JSON.stringify(body)});
  const response=await read({url:'https://example.com'},{authorization:'Bearer private-key',cookie:'session=private'});
  assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(Object.keys(seen.options),['signal']);
  assert.equal(seen.url,'https://example.com');
  assert.equal((await read({url:'https://example.com'},{origin:'https://evil.example'})).status,403);
  assert.equal((await read({url:'https://example.com'},{'x-schematica-client':'0'})).status,403);
  assert.equal((await read({url:'https://example.com',headers:{cookie:'x'}})).status,400);
  assert.equal((await read({url:'x'.repeat(9000)})).status,413);
  assert.equal((await fetch(origin+'/api/web')).status,405);
});
test('static files carry validators and a conditional request gets a 304',async t=>{
  const server=createAppServer();
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const first=await fetch(origin+'/src/main.js');
  assert.equal(first.status,200);
  assert.equal(first.headers.get('cache-control'),'no-cache','the browser revalidates every load');
  const etag=first.headers.get('etag'), modified=first.headers.get('last-modified');
  assert.match(etag||'',/^W\/"[^"]+"$/,'a weak validator the proxy may recompress behind');
  assert.ok(!Number.isNaN(Date.parse(modified||'')),`last-modified is a date: ${modified}`);
  await first.arrayBuffer();
  const byTag=await fetch(origin+'/src/main.js',{headers:{'if-none-match':etag}});
  assert.equal(byTag.status,304); assert.equal((await byTag.arrayBuffer()).byteLength,0);
  assert.equal(byTag.headers.get('etag'),etag,'the 304 repeats the validator');
  assert.equal(byTag.headers.get('cache-control'),'no-cache');
  const byDate=await fetch(origin+'/src/main.js',{headers:{'if-modified-since':modified}});
  assert.equal(byDate.status,304); await byDate.arrayBuffer();
  const stale=await fetch(origin+'/src/main.js',{headers:{'if-none-match':'W/"something-else"','if-modified-since':modified}});
  assert.equal(stale.status,200,'a mismatched tag wins over a matching date'); await stale.arrayBuffer();
  const html=await fetch(origin+'/index.html',{headers:{'if-none-match':etag}});
  assert.equal(html.status,200,'a tag for another file does not match'); await html.arrayBuffer();
  const head=await fetch(origin+'/css/style.css',{method:'HEAD'});
  assert.equal(head.status,200); assert.ok(head.headers.get('etag')); await head.arrayBuffer();
});
test('a release serves its files under an immutable per-release path and points the pages at it',async t=>{
  const sha='c0ffee'.repeat(6)+'abcd';
  const server=createAppServer({release:sha});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const prefix='r/'+sha.slice(0,12)+'/';
  const html=await (await fetch(origin+'/index.html')).text();
  assert.ok(html.includes(`<script type="module" src="${prefix}src/main.js"></script>`),'the entry module moves under the release path');
  assert.ok(html.includes(`<link rel="stylesheet" href="${prefix}css/style.css">`),'so does the stylesheet');
  assert.ok(html.includes(`<link rel="modulepreload" href="${prefix}src/main.js">`),'and every preload');
  assert.ok(!/(?:src|href)="(?:src|css|vendor)\//.test(html),'nothing is left on the revalidated path');
  const guide=await (await fetch(origin+'/guide.html')).text();
  assert.ok(guide.includes(`src="${prefix}src/guide.js"`)&&guide.includes('<a href="index.html"'),'the guide is rewritten the same way and page links stay');
  const front=await (await fetch(origin+'/')).text();
  assert.ok(front.includes(`src="${prefix}src/welcome.js"`)&&!front.includes('src/main.js'),'the site opens on the overview, not the editor');
  assert.ok(front.includes("location.replace('index.html' + location.search + location.hash)"),'which sends a link to a board on to the editor');
  const page=await fetch(origin+'/');
  assert.equal(page.headers.get('cache-control'),'no-cache','the page itself is still revalidated'); await page.arrayBuffer();
  const mod=await fetch(origin+'/'+prefix+'src/main.js');
  assert.equal(mod.status,200);
  assert.equal(mod.headers.get('cache-control'),'public, max-age=31536000, immutable');
  assert.equal(mod.headers.get('content-type'),'text/javascript; charset=utf-8');
  assert.ok(mod.headers.get('etag'));
  assert.equal((await mod.text()).length,(await (await fetch(origin+'/src/main.js')).text()).length,'same bytes as the plain path');
  const plain=await fetch(origin+'/src/main.js');
  assert.equal(plain.headers.get('cache-control'),'no-cache','the plain path keeps revalidating for old tabs and the deploy check'); await plain.arrayBuffer();
  const runtime=await fetch(origin+'/'+prefix+'src/ai/runtime.js');
  assert.equal(runtime.status,200);
  assert.equal(runtime.headers.get('cache-control'),'no-store','the generated runtime flags follow the server config, not the release');
  assert.match(await runtime.text(),/BACKEND = true/);
  for(const path of ['/r/'+sha.slice(0,12)+'/server/index.js','/r/'+sha.slice(0,12)+'/index.html','/r/'+sha.slice(0,12)+'/../src/main.js','/r/zz/src/main.js','/r/'+sha.slice(0,12)+'/']) {
    const res=await fetch(origin+path); assert.equal(res.status,404,path); await res.arrayBuffer();
  }
  const other=await fetch(origin+'/r/'+'0'.repeat(12)+'/src/main.js');
  assert.equal(other.status,404,'an old release URL must never return another release\'s immutable bytes'); await other.arrayBuffer();
  const plainServer=createAppServer();
  plainServer.listen(0,'127.0.0.1'); await once(plainServer,'listening');
  t.after(()=>new Promise(resolve=>{plainServer.close(resolve);plainServer.closeAllConnections();}));
  const local=await (await fetch(`http://127.0.0.1:${plainServer.address().port}/index.html`)).text();
  assert.ok(local.includes('src="src/main.js"'),'without a release the pages are served as committed');
  const none=await fetch(`http://127.0.0.1:${plainServer.address().port}/r/${sha.slice(0,12)}/src/main.js`);
  assert.equal(none.status,404,'no release, no release paths'); await none.arrayBuffer();
  assert.throws(()=>createAppServer({release:'not-a-sha'}),/SCHEMATICA_RELEASE/);
});

test('a recording is served in byte ranges, as browsers ask for video', async t => {
  const server = createAppServer();
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}/css/welcome/hardware.mp4`;
  const whole = await fetch(url);
  const bytes = Buffer.from(await whole.arrayBuffer());
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(whole.headers.get('content-length')), bytes.length);
  const part = await fetch(url, { headers: { range: 'bytes=100-299' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 100-299/${bytes.length}`);
  assert.equal(part.headers.get('content-length'), '200');
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(100, 300), 'the bytes are the ones asked for');
  const open = await fetch(url, { headers: { range: `bytes=${bytes.length - 50}-` } });
  assert.equal(open.status, 206);
  assert.deepEqual(Buffer.from(await open.arrayBuffer()), bytes.subarray(-50), 'an open range runs to the end');
  const tail = await fetch(url, { headers: { range: 'bytes=-64' } });
  assert.equal(tail.headers.get('content-range'), `bytes ${bytes.length - 64}-${bytes.length - 1}/${bytes.length}`);
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), bytes.subarray(-64), 'a suffix range is the last bytes');
  const long = await fetch(url, { headers: { range: `bytes=0-${bytes.length * 2}` } });
  assert.equal(long.headers.get('content-range'), `bytes 0-${bytes.length - 1}/${bytes.length}`, 'an end past the file is clamped'); await long.arrayBuffer();
  const past = await fetch(url, { headers: { range: `bytes=${bytes.length}-` } });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), `bytes */${bytes.length}`); await past.arrayBuffer();
  for (const range of ['bytes=5-2', 'bytes=-0']) { const bad = await fetch(url, { headers: { range } }); assert.equal(bad.status, 416, range); await bad.arrayBuffer(); }
  for (const range of ['bytes=0-10,20-30', 'items=0-10', 'bytes=a-b']) { const ignored = await fetch(url, { headers: { range } }); assert.equal(ignored.status, 200, `${range} gets the whole file`); await ignored.arrayBuffer(); }
  const head = await fetch(url, { method: 'HEAD', headers: { range: 'bytes=0-9' } });
  assert.equal(head.status, 206); assert.equal(head.headers.get('content-length'), '10'); await head.arrayBuffer();
  const script = await fetch(`http://127.0.0.1:${server.address().port}/src/main.js`, { headers: { range: 'bytes=0-9' } });
  assert.equal(script.status, 200, 'only video is served in ranges'); await script.arrayBuffer();
});

test('page validators change with the release even when the source HTML is unchanged', async t => {
  const servers = ['a'.repeat(40), 'b'.repeat(40)].map(release => createAppServer({ release }));
  for (const server of servers) {
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  }
  const origins = servers.map(server => `http://127.0.0.1:${server.address().port}`);
  const first = await fetch(origins[0] + '/index.html');
  const tag = first.headers.get('etag'), date = first.headers.get('last-modified');
  assert.match(await first.text(), /r\/aaaaaaaaaaaa\/src\/main.js/);
  const second = await fetch(origins[1] + '/index.html', { headers: { 'if-none-match': tag } });
  assert.equal(second.status, 200);
  assert.notEqual(second.headers.get('etag'), tag);
  assert.match(await second.text(), /r\/bbbbbbbbbbbb\/src\/main.js/);
  const dateOnly = await fetch(origins[1] + '/index.html', { headers: { 'if-modified-since': date } });
  assert.equal(dateOnly.status, 200, 'the source file date cannot validate release-rewritten HTML');
  await dateOnly.arrayBuffer();
});

test('same-size edits within one second invalidate a static module ETag', async t => {
  const root = await mkdtemp(join(tmpdir(), 'schematica-cache-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'));
  const file = join(root, 'src', 'sample.js');
  await writeFile(file, 'export const value = 1;');
  await utimes(file, 1700000000.1, 1700000000.1);
  const server = createAppServer({ root });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}/src/sample.js`;
  const first = await fetch(url), tag = first.headers.get('etag');
  await first.arrayBuffer();
  await writeFile(file, 'export const value = 2;');
  await utimes(file, 1700000000.2, 1700000000.2);
  const next = await fetch(url, { headers: { 'if-none-match': tag } });
  assert.equal(next.status, 200);
  assert.equal(await next.text(), 'export const value = 2;');
});
test('text files are compressed once by the app, and only for a client that takes gzip',async t=>{
  const { request } = await import('node:http');
  const { gunzipSync } = await import('node:zlib');
  const root = await mkdtemp(join(tmpdir(), 'schematica-gzip-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src', 'a.js'), 'export const a = 1;\n'.repeat(50));
  const server = createAppServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const get = (encoding, method = 'GET') => new Promise((resolve, reject) => {
    request({ port: server.address().port, host: '127.0.0.1', path: '/src/a.js', method, agent: false, headers: encoding ? { 'accept-encoding': encoding } : {} }, (res) => {
      const parts = []; res.on('data', (b) => parts.push(b)); res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject).end();
  });
  const zipped = await get('zstd, gzip');
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.equal(zipped.headers.vary, 'accept-encoding');
  assert.equal(Number(zipped.headers['content-length']), zipped.body.length);
  assert.equal(gunzipSync(zipped.body).toString(), 'export const a = 1;\n'.repeat(50));
  assert.equal((await get('gzip', 'HEAD')).body.length, 0);
  for (const encoding of ['', 'identity', 'gzip;q=0', 'br']) {
    const plain = await get(encoding);
    assert.equal(plain.headers['content-encoding'], undefined, encoding);
    assert.equal(plain.body.toString(), 'export const a = 1;\n'.repeat(50));
  }
  await writeFile(join(root, 'src', 'a.js'), 'export const a = 22;\n');
  assert.equal(gunzipSync((await get('gzip')).body).toString(), 'export const a = 22;\n', 'a changed file is compressed again');
});
