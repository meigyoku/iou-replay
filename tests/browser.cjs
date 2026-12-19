/* Isolated, offline browser acceptance tests for a local build. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium}=require('playwright');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {readFileSync}=require('node:fs');
const dist = pathToFileURL(resolve(process.env.TARGET || 'docs/index.html')).href;
let browser;

test.before(async () => { browser=await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'chrome',headless:true}); });
test.after(async () => { await browser?.close(); });
async function fixture(t, width=1380, height=860) {
  const page=await browser.newPage({viewport:{width,height},offline:true,reducedMotion:'reduce',acceptDownloads:true});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{ if(/^https?:/.test(r.url()))errors.push(r.url()); });
  t.after(async () => { await page.close();assert.deepEqual(errors,[]); });
  await page.goto(dist);
  await page.waitForSelector('#overlay text');
  return page;
}

const txt=(p,id)=>p.locator(id).innerText();
const noOverflow=async p=>{
  const result=await p.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth]);
  assert.ok(result[1]<=result[0],result.join(' → '));
};
async function load(p,gt,dt){
  await p.click('#open');
  await p.setInputFiles('#truth-file',gt);
  await p.setInputFiles('#pred-file',dt);
  await p.click('#load-data');
}
const asFile=(obj,name='input.json')=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
const base={images:[{id:1,width:1024,height:512,file_name:'sensitive/path.jpg'}],categories:[{id:1,name:'hidden-label'}],annotations:[{id:1,bbox:[10,10,100,100],image_id:1,category_id:1}]};
const pred=[{image_id:1,category_id:1,bbox:[10,10,80,80],score:.9},{image_id:1,category_id:1,bbox:[10,10,100,100],score:.6}];

test('demo, score exchange, recalculation and step controls',async t=>{
  const p=await fixture(t);
  await noOverflow(p);
  assert.match(await txt(p,'#verdict'),/P1/);
  assert.match(await txt(p,'#summary'),/1 matched/i);
  await p.click('#swap');
  assert.match(await txt(p,'#summary'),/2 matched/i);
  await p.click('#reset');
  assert.match(await txt(p,'#summary'),/1 matched/i);
  await p.click('#previous');
  assert.equal(await p.locator('#step').inputValue(),'1');
  await p.click('#next');
  assert.equal(await p.locator('#step').inputValue(),'2');
  await p.locator('#threshold').press('End');
  assert.equal(await p.locator('#threshold').inputValue(),'100');
  await p.click('#reset');
  await p.click('#replay');
  assert.equal(await p.locator('#step').inputValue(),'1');
  await p.waitForFunction(()=>document.querySelector('#step').value==='2');
});
test('all viewports keep controls reachable',async t=>{
  const p=await fixture(t);
  for(const width of [320,360,390,600,768,930,1024,1280,1536]){
    await p.setViewportSize({width,height:844});
    await noOverflow(p);
    await p.click('#open');
    await noOverflow(p);
    await p.keyboard.press('Escape');
  }
});
test('COCO import, zero-image export, restore',async t=>{
  const p=await fixture(t);
  await load(p,asFile(base),asFile(pred));
  await p.waitForSelector('dialog[open]',{state:'detached'});
  const download=p.waitForEvent('download');
  await p.click('#save');
  const data=JSON.parse(readFileSync(await (await download).path(),'utf8'));
  assert.doesNotMatch(JSON.stringify(data),/sensitive|hidden-label|path.jpg/);
  assert.equal(data.predictions.length,2);
  await p.reload();
  await p.click('#open');
  await p.setInputFiles('#case-file',asFile(data));
  await p.waitForSelector('dialog[open]',{state:'detached'});
  assert.match(await txt(p,'#summary'),/1 matched/i);
  assert.match(await txt(p,'#verdict'),/P1/);
});
test('bad inputs are recoverable and a class with no predictions works',async t=>{
  const p=await fixture(t);
  await load(p,asFile(base),asFile([{...pred[0],image_id:100}]));
  await p.waitForSelector('#file-error:not(:empty)');
  assert.match(await txt(p,'#file-error'),/image_id/);
  await p.setInputFiles('#pred-file',asFile([]));
  await p.click('#load-data');
  await p.waitForSelector('dialog[open]',{state:'detached'});
  assert.equal(await p.isDisabled('#swap'),true);
  assert.equal(await p.isDisabled('#replay'),true);
  assert.match(await txt(p,'#summary'),/1 missed/i);
});
test('two competing targets, selected cell determines the swap, rounded scores stay distinct',async t=>{
  const p=await fixture(t);
  const a=[10,10,100,100],b=[40,10,100,100];
  const pair={...base,annotations:[a,b].map((bbox,i)=>({...base.annotations[0],id:i+1,bbox}))};
  const three=[a,b,a].map((bbox,i)=>({...pred[0],bbox,score:[.9064,.9063,.9062][i]}));
  await load(p,asFile(pair),asFile(three));
  await p.waitForSelector('dialog[open]',{state:'detached'});
  assert.match(await txt(p,'#swap'),/P1 and P3/);
  await p.click('[data-rank="2"] [data-target="1"]');
  assert.match(await txt(p,'#swap'),/P2 and P3/);
  assert.match(await txt(p,'#detail'),/P2/);
  assert.match(await txt(p,'#matrix'),/0.9063/);
  await p.click('#swap');
  await p.click('#reset');
  await load(p,asFile(base),asFile([{...pred[0],bbox:[10,10,49.99,100]}]));
  await p.waitForSelector('dialog[open]',{state:'detached'});
  assert.match(await txt(p,'#matrix'),/<0.500/);
  assert.match(await txt(p,'#detail'),/<0.500/);
});
test('ground-truth-only paging changes visible labels',async t=>{
  const p=await fixture(t,390,844);
  const truth=Array.from({length:9},(_,i)=>({...base.annotations[0],id:i+1,bbox:[20+i*100,20+i*20,75,70]}));
  await load(p,asFile({...base,annotations:truth}),asFile([]));
  await p.waitForSelector('dialog[open]',{state:'detached'});
  assert.equal(await p.locator('#overlay text').first().textContent(),'G1');
  await p.click('#next-target');
  assert.equal(await p.locator('#overlay text').first().textContent(),'G4');
  await p.click('#next-target');
  assert.equal(await p.locator('#overlay text').first().textContent(),'G7');
  await noOverflow(p);
});
test('demo switching, crowd reuse and image attachment',async t=>{
  const p=await fixture(t);
  await p.click('#cases');
  await p.getByRole('button',{name:/Crowd region/}).click();
  assert.match(await txt(p,'#summary'),/2 ignored/i);
  await p.click('#cases');
  await p.getByRole('button',{name:/Double take/}).click();
  assert.match(await txt(p,'#summary'),/2 matched/i);
  await load(p,asFile({...base,images:[{...base.images[0],width:1536,height:1024}]}),asFile(pred));
  await p.waitForSelector('dialog[open]',{state:'detached'});
  await p.setInputFiles('#image-file',resolve(__dirname,'../docs/photo.webp'));
  await p.waitForSelector('#photo:not([hidden])');
  assert.match(await txt(p,'#notice'),/Attached/);
  await p.click('#image');
  assert.ok(await p.isHidden('#photo'));
});
