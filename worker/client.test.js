import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const script=readFileSync('public/index.html','utf8').match(/<script>([\s\S]*)<\/script>/)[1];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function app(expired=false){
 const nodes={}, requests=[];
 const select=s=>nodes[s]??={classList:{add(){},remove(){}},style:{},addEventListener(){},close(){},textContent:''};
 let stored=JSON.stringify({access_token:'old',refresh_token:'refresh',expires_at:expired?0:4e9});
 const context=vm.createContext({
  document:{addEventListener(){},querySelector:select,querySelectorAll:()=>[]},window:{addEventListener(){}},
  setTimeout(){},setInterval(){},navigator:{},location:{hash:''},URLSearchParams,
  Date:class extends Date{
   toLocaleDateString(locale,options){return super.toLocaleDateString(locale,{timeZone:'UTC',...options})}
   constructor(...args){super(...(args.length?args:['2026-01-01T21:30Z']))}},
  localStorage:{getItem:()=>stored,setItem:(_,value)=>stored=value,removeItem:()=>stored=null},
  fetch:async(url,options)=>{
   if(url==='/api/config')return Response.json({url:'https://example.invalid',key:'test'});
   return new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
  }
 });
 const run=code=>vm.runInContext(code,context);
 run(script);
 await tick();
 return {run,requests,select,stored:()=>stored};
}
const rows=user=>({user,batches:[]});

test('logout immediately clears storage and ignores late refresh',async()=>{
 const {run,requests,stored,select}=await app(true);
 const done=run('logout()');
 const immediate=stored();
 await tick();
 assert.equal(requests[1].options.headers.Authorization,'Bearer old');
 requests[1].reply({});
 await done;
 requests[0].reply({access_token:'late'});
 await tick();
 assert.equal(stored(),null);
 assert.equal(immediate,null);
 assert.match(select('#content').innerHTML,/loginForm/);
});
test('logout discards a pending batch response',async()=>{
 const {run,requests,select}=await app();
 run('logout()');
 await tick();
 requests[1].reply({});
 await tick();
 requests[0].reply(rows('stale'));
 await tick();
 assert.equal(run('user'),'');
 assert.match(select('#content').innerHTML,/loginForm/);
});
test('latest load wins',async()=>{
 const {run,requests}=await app();
 const done=run('load()');
 await tick();
 requests[1].reply(rows('new'));
 await done;
 requests[0].reply(rows('old'));
 await tick();
 assert.equal(run('user'),'new');
});
test('Istanbul calendar rolls over at 21 UTC',async()=>{
 const {run}=await app();
 assert.equal(run('today()'),'2026-01-02');
});
for(const action of ["quickDrink('id',{})","mutate('batches','POST',{},'success')"]){
 test(action+' distinguishes a failed reload from a failed write',async()=>{
  const {run,requests,select}=await app();
  requests[0].reply({user:'demo',batches:[sample('id')]});
  await tick();
  const done=run(action);
  await tick();
  requests[1].reply({});
  await tick();
  requests[2].reply({error:'offline'},503);
  await done;
  assert.match(select('#toast').textContent,/yenilenemedi/);
  assert.match(select('#content').innerHTML,/offline/);
 });
}
test('API navigations cannot replace the offline shell',async()=>{
 const handlers={},writes=[];
 const origin='https://example.invalid';
 vm.runInNewContext(readFileSync('public/sw.js','utf8'),{
  self:{addEventListener:(name,fn)=>handlers[name]=fn},location:{origin},URL,
  caches:{open:async()=>({put:key=>writes.push(key),match:()=>new Response('shell')})},
  fetch:async()=>Response.json({})
 });
 let response;
 handlers.fetch({request:{url:origin+'/api/config',mode:'navigate',method:'GET'},respondWith:p=>response=p});
 await response;
 assert.deepEqual(writes,[]);
 handlers.fetch({request:{url:origin+'/',mode:'navigate',method:'GET'},respondWith:p=>response=p});
 assert.equal(await (await response).text(),'shell');
});

test('a rejected refresh cannot sign out a replacement session',async()=>{
 const {run,requests,stored}=await app(true);
 run('logout()');
 await tick();
 run("saveSession({access_token:'replacement'})");
 requests[0].reply({},401);
 requests[1].reply({});
 await tick();
 assert.equal(JSON.parse(stored()).access_token,'replacement');
 assert.equal(requests.length,2);
});
test('an empty portion no longer counts as active or maturing',async()=>{
 const {run,requests,select}=await app();
 requests[0].reply({user:'demo',batches:[{
  id:'empty',name:'Empty portion',number:1,started:'2025-12-01',bottled:'2026-01-01',
  fermentDays:14,conditionDays:14,remaining:0,count:1,volume:500,drinking_days:{'2026-01-02':1}
 }]});
 await tick();
 const content=select('#content');
 assert.match(content.innerHTML,/Empty portion/);
 assert.equal(content.innerHTML.match(/<strong>00<\/strong>/g)?.length,4);
 run("filter='active';render()");
 assert.doesNotMatch(content.innerHTML,/Empty portion/);
});
test('demo drink updates stock and daily history without a write',async()=>{
 const {run,requests}=await app();
 requests[0].reply(rows('demo'));
 await tick();
 run("page='stock';toggleStockDemo()");
 await run("quickDrink('demo-amber',{})");
 assert.equal(run('demoStock[0].remaining'),15);
 assert.equal(run('demoStock[0].drinking_days[today()]'),1);
 assert.equal(requests.length,1);
});

const sample=(id,remaining=3)=>({id,name:'Test '+id,number:1,started:'2025-12-01',bottled:'2025-12-16',count:3,remaining,volume:500,conditionDays:14,fermentDays:14});
async function stocked(){
 const ctx=await app();
 ctx.requests[0].reply({user:'demo',batches:[sample('a'),sample('b'),sample('empty',0)]});
 await tick();
 return ctx;
}
test('one tap uses only the selected batch and blocks duplicate taps through reload',async()=>{
 const {run,requests,select}=await stocked();
 const done=run("quickDrink('b',{})");
 run("quickDrink('b',{})");
 await tick();
 assert.equal(requests.length,2);
 assert.equal(requests[1].url,'/api/batches/b');
 assert.deepEqual(JSON.parse(requests[1].options.body),{action:'drink',amount:1,day:'2026-01-02'});
 requests[1].reply({});
 await tick();
 requests[2].reply({user:'demo',batches:[sample('a'),sample('b',2)]});
 await done;
 await run("quickDrink('b',{})");
 assert.equal(requests.length,3);
 assert.match(select('#toast').textContent,/Test b/);
});
test('missing, depleted, excessive and offline drinks never send',async()=>{
 const {run,requests}=await stocked();
 await run("quickDrink('unknown',{})");
 await run("quickDrink('empty',{})");
 await run("recordDrink('a',4,today(),{})");
 await run("navigator.onLine=false;quickDrink('a',{})");
 assert.equal(requests.length,1);
});
test('a rejected quantity write keeps stock and reports the error',async()=>{
 const {run,requests,select}=await stocked();
 const done=run("recordDrink('a',2,today(),{})");
 await tick();
 assert.equal(JSON.parse(requests[1].options.body).amount,2);
 requests[1].reply({error:'rejected'},409);
 await done;
 assert.equal(run('batches[0].remaining'),3);
 assert.equal(select('#toast').textContent,'rejected');
});

for(const [scenario,remaining,history,showDate,early] of [
 ['untouched',3,{},true,false],
 ['stock adjustment only',2,undefined,true,false],
 ['first drink',2,{'2026-01-01':1},false,false],
 ['early drink',2,{'2026-01-01':1},false,true],
 ['invalid history',2,{'2025-12-15':1,'2025-12-32':1,'2026-01-03':1,'2026-01-01':0,'2026-01-02':-1},true,false]
]){
 test('first sip on stock and batch cards: '+scenario,async()=>{
  const {run,requests,select}=await app();
  const batch={...sample('one',remaining),drinking_days:history};
  if(early)batch.bottled='2025-12-30';
  requests[0].reply({user:'demo',batches:[batch]});
  await tick();
  assert.equal(select('#content').innerHTML.includes('class="sip-date"'),showDate);
  run("page='stock';render()");
  const status=select('#content').innerHTML.match(/class="stock-readiness">([\s\S]*?)<\/div>/)[1];
  assert.equal(status.includes('En erken ilk'),showDate);
  assert.equal(status.includes('<time'),showDate);
  assert.ok(status.endsWith(run(early?'stages[2]':'stages[3]')));
 });
}
