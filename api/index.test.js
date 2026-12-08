import{test}from'node:test';import assert from'node:assert/strict';import vm from'node:vm';import{readFileSync}from'node:fs';import handler from'./index.js';
function res(){return{setHeader(){},status(n){this.code=n;return this},json(v){this.body=v;return this}}}
test('missing config reports setup state',async()=>{delete process.env.SUPABASE_URL;let r=res();await handler({url:'/api/config',method:'GET',headers:{}},r);assert.equal(r.code,503)});
test('protected routes reject missing session',async()=>{process.env.SUPABASE_URL='https://test.supabase.co';process.env.SUPABASE_PUBLISHABLE_KEY='test';let r=res();await handler({url:'/api/batches',method:'GET',headers:{}},r);assert.equal(r.code,401)});
test('nonmembers cannot read or mutate shared records',async()=>{const original=global.fetch;let calls=0;global.fetch=async()=>{calls++;return Response.json(calls===1?{id:'user',email:'a@example.com'}:[])};try{let r=res();await handler({url:'/api/batches',method:'POST',headers:{authorization:'Bearer token'},body:{}},r);assert.equal(r.code,403);assert.equal(calls,2)}finally{global.fetch=original}});
test('built client syntax and token authentication',()=>{const h=readFileSync('public/index.html','utf8');new vm.Script(h.match(/<script>([\s\S]*)<\/script>/)[1]);assert.match(h,/Authorization:'Bearer '\+token/);assert.match(h,/startAuth\(\);/);assert.doesNotMatch(h,/window.addEventListener\('online',load\)/)});
function mockMemberFetch(extraResponse){
 const original=global.fetch;
 const calls=[];
 global.fetch=async(url,options)=>{
  calls.push({url,options});
  if(calls.length===1)return Response.json({id:'user'});
  if(calls.length===2)return Response.json([{user_id:'user'}]);
  return extraResponse?extraResponse(calls):new Response('null',{headers:{'Content-Type':'application/json'}});
 };
 return{calls,restore:()=>{global.fetch=original}};
}
test('stock consumption uses atomic database RPC',async()=>{const{calls,restore}=mockMemberFetch();try{let r=res();await handler({url:'/api/batches/11111111-1111-1111-1111-111111111111',method:'PATCH',headers:{authorization:'Bearer token'},body:{action:'consume',amount:2}},r);assert.equal(r.code,200);assert.match(calls[2].url,/rpc\/consume_bottles$/);assert.deepEqual(JSON.parse(calls[2].options.body),{batch_id:'11111111-1111-1111-1111-111111111111',amount:2})}finally{restore()}});
test('edit validates fields and calls edit_brew RPC',async()=>{
 const badMock=mockMemberFetch();
 try{let bad=res();await handler({url:'/api/batches/11111111-1111-1111-1111-111111111111',method:'PATCH',headers:{authorization:'Bearer token'},body:{action:'edit',name:' ',started:'2026-01-01',fermentDays:14,conditionDays:14}},bad);assert.equal(bad.code,400);assert.equal(badMock.calls.length,2)}finally{badMock.restore()}
 const okMock=mockMemberFetch();
 try{let ok=res();const payload={action:'edit',name:'Yeni Stout',started:'2026-01-01',fermentDays:14,conditionDays:21};await handler({url:'/api/batches/11111111-1111-1111-1111-111111111111',method:'PATCH',headers:{authorization:'Bearer token'},body:payload},ok);assert.equal(ok.code,200);assert.match(okMock.calls[2].url,/rpc\/edit_brew$/);assert.deepEqual(JSON.parse(okMock.calls[2].options.body),{target:'11111111-1111-1111-1111-111111111111',fields:payload})}finally{okMock.restore()}
});
test('delete, drink, partial and continueBottling call expected RPCs',async()=>{
 const batchUrl='/api/batches/11111111-1111-1111-1111-111111111111';
 const portionId='22222222-2222-4222-8222-222222222222';
 for(const[body,rpcName,expected]of[
  [{action:'delete',parts:1},/rpc\/delete_brew$/,{target:'11111111-1111-1111-1111-111111111111',expected_parts:1}],
  [{action:'drink',day:'2026-01-20',amount:3},/rpc\/record_drink$/,{batch_id:'11111111-1111-1111-1111-111111111111',drink_day:'2026-01-20',amount:3}],
  [{action:'continueBottling',portionId},/rpc\/continue_bottling$/,{production:'11111111-1111-1111-1111-111111111111',portion_id:portionId}]
 ]){
  const{calls,restore}=mockMemberFetch();
  try{let r=res();await handler({url:batchUrl,method:'PATCH',headers:{authorization:'Bearer token'},body},r);assert.equal(r.code,200);assert.match(calls[2].url,rpcName);assert.deepEqual(JSON.parse(calls[2].options.body),expected)}finally{restore()}
 }
 const{calls,restore}=mockMemberFetch(calls=>Response.json(calls.length===3?[{started:'2026-01-01',bottled:null}]:null));
 try{let r=res();await handler({url:batchUrl,method:'PATCH',headers:{authorization:'Bearer token'},body:{action:'partial',portionId,bottled:'2026-01-15',count:10,volume:500,sugarRate:6}},r);assert.equal(r.code,200);assert.match(calls[3].url,/rpc\/bottle_portion$/);assert.deepEqual(JSON.parse(calls[3].options.body),{production:'11111111-1111-1111-1111-111111111111',portion_id:portionId,bottled_on:'2026-01-15',bottles:10,ml:500,sugar:6})}finally{restore()}
});
