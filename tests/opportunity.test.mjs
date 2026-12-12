import test from "node:test";
import assert from "node:assert/strict";
import { ID } from "../scripts/core.mjs";
import { reactionCycle,canReact,movementExempt,reactionOwner,meleeChoices,movementPath,samplePath,firstExit,
  planOpportunity,resolveOpportunity,spendOpportunity,useOpportunity,chooseOpportunity,registerOpportunitySocket,
  preOpportunityMove,ignoreNextOpportunity,registerOpportunity } from "../scripts/opportunity.mjs";
let seq=0;
const ctx=id=>({socketdata:{userId:id}});
function setup() {
  const n=++seq,notes=[],calls=[],handlers={},hooks={};
  const gm={id:"gm",isGM:true,active:true},player={id:"player",active:true},outsider={id:"outsider",active:true};
  const users=[gm,player,outsider];users.activeGM=gm;users.get=id=>users.find(u=>u.id===id);
  const scene={id:"s",grid:{units:"ft"},tokens:[]};scene.tokens.get=id=>scene.tokens.find(t=>t.id===id);
  const actor={uuid:`Actor.a${n}`,items:[],effects:[],statuses:new Set(),flags:{},testUserPermission:u=>["gm","player"].includes(u.id),
    async setFlag(scope,key,value){(this.flags[scope]??={})[key]=value;}};
  const targetActor={...actor,uuid:`Actor.m${n}`,items:[],flags:{},statuses:new Set()};
  const token=(id,x,disposition,a)=>{
    const doc={uuid:`Scene.s.Token.${id}`,id,name:id,parent:scene,x,y:0,elevation:0,level:null,disposition,actor:a,
      testUserPermission:u=>["gm","player"].includes(u.id)};
    doc._source=doc;
    doc.clone=p=>({...doc,...p,_source:p});
    doc.move=async(points,options)=>{calls.push({move:points,options});Object.assign(doc,points.at(-1));};
    doc.object={document:doc,actor:a,control(){canvas.tokens.controlled=[this];},release(){canvas.tokens.controlled=[];}};
    return doc;
  };
  const reactor=token(`r${n}`,0,1,actor),mover=token(`m${n}`,100,-1,targetActor);scene.tokens.push(reactor,mover);
  const weapon={uuid:`${actor.uuid}.Item.sword`,name:"Sword",type:"weapon",actor,system:{equipped:true,quantity:1,properties:new Set(),range:{reach:5,units:"ft"},activities:[]}};
  const activity={uuid:`${weapon.uuid}.Activity.attack`,name:"Attack",actor,item:weapon,attack:{type:{classification:"weapon"}},validAttackTypes:new Set(["melee"])};
  weapon.system.activities.push(activity);actor.items.push(weapon);
  const combat={id:`combat${n}`,started:true,round:1,turn:1,scene,turns:[{id:"r",actor},{id:"m",actor:targetActor}]};
  globalThis.game={user:gm,users,combat,time:{worldTime:1},settings:{get:()=>true}};
  globalThis.canvas={scene,dimensions:{size:100,distance:5},tokens:{controlled:[]}};
  globalThis.CONFIG={Token:{objectClass:class {constructor(document){this.document=document;}}}};
  globalThis.ui={notifications:{info:t=>notes.push(t),warn:t=>notes.push(t),error:t=>notes.push(t)}};
  globalThis.MidiQOL={hasUsedReaction:a=>Boolean(a.nativeUsed),checkIncapacitated:()=>false,canSee:()=>true,
    getDistance:(a,b)=>Math.hypot(a.document.x-b.document.x,a.document.y-b.document.y)/20,
    async setReactionUsed(a){a.nativeUsed=true;},async completeActivityUse(...args){calls.push({attack:args});return {attackRoll:{}};}};
  const docs=new Map([reactor,mover,activity,weapon,actor].map(d=>[d.uuid,d]));
  globalThis.fromUuid=async key=>docs.get(key);
  globalThis.foundry={utils:{randomID:()=>`ticket${++seq}`},applications:{api:{}}};
  globalThis.Hooks={on:(name,cb)=>{hooks[name]=cb;}};
  const socket={register(name,handler){handlers[name]=handler;},async executeAsUser(name,userId,request){
    calls.push({name,userId,request});
    if(name==="opportunityChoose") return activity.uuid;
    if(name==="opportunityUse") return {rolled:true};
    return handlers[name].call(ctx("player"),request);
  }};
  registerOpportunitySocket(socket);
  const path=[{x:100,y:0,elevation:0,level:null},{x:300,y:0,elevation:0,level:null}];
  const plan=()=>planOpportunity.call(ctx("player"),{tokenUuid:mover.uuid,path});
  const resolve=async p=>{
    Object.assign(mover,p.events[0].point);
    return resolveOpportunity.call(ctx("player"),{tokenUuid:mover.uuid,id:p.id,index:0});
  };
  const attackRequest=()=>({id:`use${n}`,reactorUuid:reactor.uuid,tokenUuid:mover.uuid,activityUuid:activity.uuid,reach:5,
    point:{x:100,y:0,elevation:0,level:null},reactorPosition:{x:0,y:0,elevation:0,level:null},stamp:`${combat.id}/1/1`});
  return {actor,targetActor,reactor,mover,weapon,activity,combat,gm,player,outsider,users,scene,notes,calls,hooks,socket,path,plan,resolve,attackRequest};
}

test("reaction refreshes at owner's turn, not every enemy turn or round boundary",()=>{
  const {actor,combat}=setup();combat.turns.push({id:"other",actor:{uuid:"other"}});
  const key=reactionCycle(actor);combat.turn=2;assert.equal(reactionCycle(actor),key);
  combat.round=2;combat.turn=0;assert.notEqual(reactionCycle(actor),key);
  combat.turns.reverse();combat.round=1;combat.turn=2;const before=reactionCycle(actor);
  combat.round=2;combat.turn=0;assert.equal(reactionCycle(actor),before);
  combat.started=false;assert.equal(reactionCycle(actor),null);
});
test("reaction restrictions include native use, persistent module use, incapacitation and missing initiative",()=>{
  const {actor,combat}=setup();assert.equal(canReact(actor),true);
  actor.nativeUsed=true;assert.equal(canReact(actor),false);actor.nativeUsed=false;
  actor.flags[ID]={opportunityUsed:reactionCycle(actor)};assert.equal(canReact(actor),false);actor.flags={};
  actor.statuses.add("unconscious");assert.equal(canReact(actor),false);actor.statuses.clear();
  combat.turns=[];assert.equal(canReact(actor),false);
});
test("disengage and explicit active exemption suppress offers, disabled effects do not",()=>{
  const {mover}=setup();assert.equal(movementExempt(mover),false);
  mover.actor.statuses.add("disengage");assert.equal(movementExempt(mover),true);mover.actor.statuses.clear();
  mover.actor.effects=[{flags:{[ID]:{noOpportunity:true}}}];assert.equal(movementExempt(mover),true);
  mover.actor.effects[0].disabled=true;assert.equal(movementExempt(mover),false);
});
test("owner chooses active assigned character, then another owner, then GM",()=>{
  const {actor,users,player,gm}=setup();assert.equal(reactionOwner(actor),player);
  player.active=false;assert.equal(reactionOwner(actor),gm);
  const second={id:"player",active:true,character:actor};users.push(second);assert.equal(reactionOwner(actor),second);
});
test("only equipped melee weapon activities are offered; reach converts to metric",()=>{
  const {actor,weapon,activity,scene}=setup();assert.equal(meleeChoices(actor,scene)[0].reach,5);
  scene.grid.units="m";assert.equal(meleeChoices(actor,scene)[0].reach,1.5);
  weapon.system.range.reach=10;assert.equal(meleeChoices(actor,scene)[0].reach,3);
  weapon.system.equipped=false;assert.deepEqual(meleeChoices(actor,scene),[]);weapon.system.equipped=true;
  activity.validAttackTypes=new Set(["ranged"]);assert.deepEqual(meleeChoices(actor,scene),[]);
});
test("path preserves waypoints and elevation without replaying historical positions",()=>{
  const {mover}=setup();const destination={x:300,y:200,elevation:10};
  const path=movementPath(mover,{passed:{waypoints:[{x:-100,y:0,elevation:0},{x:100,y:0,elevation:0}]},
    pending:{waypoints:[{x:100,y:200,elevation:5},destination]},destination});
  assert.deepEqual(path.map(p=>[p.x,p.y,p.elevation]),[[100,0,0],[100,200,5],[300,200,10]]);
  assert.throws(()=>movementPath(mover,{destination:{x:Infinity,y:1}}),/inválido/);
});
test("path scan detects exit, including entering and leaving during one drag, but not approach",()=>{
  const samples=samplePath([{x:-200,y:0,elevation:0},{x:200,y:0,elevation:0}],100,5);
  const exit=firstExit(samples,5,p=>Math.abs(p.x)/20);assert.equal(exit.point.x,100);
  assert.equal(firstExit(samples.slice(0,8),5,p=>Math.abs(p.x)/20),null);
  assert.throws(()=>samplePath([{x:0,y:0,elevation:0},{x:1e9,y:0,elevation:0}],100,5),/longo/);
});
test("GM plan finds first in-range stopping point without moving real documents",async()=>{
  const {plan,mover,reactor}=setup();const p=await plan();assert.equal(p.events.length,1);assert.equal(p.events[0].point.x,100);
  assert.equal(mover.x,100);assert.equal(reactor.x,0);
});
test("different weapon reaches produce ordered offers at their own exit boundaries",async()=>{
  const {plan,weapon,actor}=setup();const pole={...weapon,name:"Glaive",system:{...weapon.system,range:{reach:10,units:"ft"}}};actor.items.push(pole);
  const p=await plan();assert.deepEqual(p.events.map(e=>e.point.x),[100,200]);
});
test("friendly, neutral, disengaged and spent-reactor movement has no offers",async()=>{
  for(const kind of ["friendly","neutral","disengage","spent"]){
    const {plan,mover,actor}=setup();if(kind==="friendly")mover.disposition=1;
    if(kind==="neutral")mover.disposition=0;if(kind==="disengage")mover.actor.statuses.add("disengage");if(kind==="spent")actor.nativeUsed=true;
    assert.equal((await plan()).events.length,0,kind);
  }
});
test("GM rejects unauthorized, stale and cross-scene plans",async()=>{
  const {plan,mover,path,combat}=setup();
  await assert.rejects(planOpportunity.call(ctx("outsider"),{tokenUuid:mover.uuid,path}),/permissão/);
  mover.x=50;await assert.rejects(plan(),/inicial mudou/);mover.x=100;
  combat.scene={id:"elsewhere"};await assert.rejects(plan(),/cena/);
});
test("acceptance dispatches chosen activity to owner, records reaction and stops movement",async()=>{
  const {plan,resolve,calls,actor,activity}=setup();assert.deepEqual(await resolve(await plan()),{stop:true});
  const use=calls.find(c=>c.name==="opportunityUse");assert.equal(use.userId,"player");assert.equal(use.request.activityUuid,activity.uuid);
  assert.equal(actor.flags[ID].opportunityUsed,reactionCycle(actor));assert.equal(actor.nativeUsed,true);
});
test("declining does not spend reaction and allows remaining movement",async()=>{
  const {plan,resolve,socket,actor}=setup();socket.executeAsUser=async()=>null;
  assert.deepEqual(await resolve(await plan()),{stop:false});assert.equal(canReact(actor),true);assert.equal(actor.nativeUsed,undefined);
});
test("blocked sight or wall never prompts",async()=>{
  const {plan,resolve,calls}=setup();const p=await plan();MidiQOL.canSee=()=>false;
  assert.deepEqual(await resolve(p),{stop:false});assert.equal(calls.length,0);
});
test("replayed tickets and changed turn cannot trigger another weapon use",async()=>{
  const {plan,resolve,combat}=setup();const p=await plan();await resolve(p);await assert.rejects(resolve(p),/mudou/);
  const s=setup(),q=await s.plan();s.combat.turn=0;await assert.rejects(s.resolve(q),/mudou/);
});
test("simultaneous offers reserve actor so another mover cannot prompt it",async()=>{
  const {plan,resolve,socket,actor}=setup();const p=await plan();let finish;
  socket.executeAsUser=async()=>new Promise(r=>{finish=r;});
  const pending=resolve(p);await new Promise(r=>setImmediate(r));assert.equal(canReact(actor),false);
  finish(null);await pending;assert.equal(canReact(actor),true);
});
test("unresolved workflow retains reservation until owner's next turn",async()=>{
  const {plan,resolve,socket,activity,actor,combat}=setup();socket.executeAsUser=async name=>name==="opportunityChoose"?activity.uuid:{unknown:true};
  assert.deepEqual(await resolve(await plan()),{stop:true});assert.equal(canReact(actor),false);
  combat.round=2;combat.turn=0;assert.equal(canReact(actor),true);
});
test("cancelled use stops at boundary but does not mark a reaction as rolled",async()=>{
  const {plan,resolve,socket,activity,actor}=setup();socket.executeAsUser=async name=>name==="opportunityChoose"?activity.uuid:{cancelled:true};
  assert.deepEqual(await resolve(await plan()),{stop:true});assert.equal(canReact(actor),true);
});
test("turn change during a declined offer leaves movement stopped",async()=>{
  const {plan,resolve,socket,combat}=setup();socket.executeAsUser=async()=>{combat.turn=0;return null;};
  assert.deepEqual(await resolve(await plan()),{stop:true});
});
test("accepted offer replays only to in-range boundary and never completes departure",async()=>{
  const {mover,actor,path,calls}=setup();
  mover.x=50;path[0].x=50;
  assert.equal(preOpportunityMove(mover,{method:"dragging",destination:path[1]}),false);
  await new Promise(r=>setTimeout(r,20));assert.equal(mover.x,100);
  assert.equal(actor.nativeUsed,true);assert.equal(calls.filter(c=>c.move).length,1);
});
test("declining midway through a multi-waypoint path preserves remaining route",async()=>{
  const {mover,path,socket,calls}=setup();const original=socket.executeAsUser.bind(socket);
  socket.executeAsUser=(name,...args)=>name==="opportunityChoose"?Promise.resolve(null):original(name,...args);
  mover.x=50;path[0].x=50;const corner={x:200,y:0,elevation:0,level:null},destination={x:200,y:200,elevation:0,level:null};
  assert.equal(preOpportunityMove(mover,{method:"dragging",pending:{waypoints:[corner,destination]},destination}),false);
  await new Promise(r=>setTimeout(r,20));assert.equal(mover.x,200);assert.equal(mover.y,200);
  assert.deepEqual(calls.filter(c=>c.move).at(-1).move.map(p=>[p.x,p.y]),[[200,0],[200,200]]);
});
test("weapon endpoint requires authenticated GM and controls correct token with original target",async()=>{
  const {attackRequest,player,calls,activity,mover,reactor}=setup();const r=attackRequest();game.user=player;
  await assert.rejects(useOpportunity.call(ctx("outsider"),r),/autorização/);
  const result=await useOpportunity.call(ctx("gm"),r);assert.equal(result.rolled,true);
  const args=calls.find(c=>c.attack).attack;assert.equal(args[0],activity.uuid);
  assert.deepEqual(args[1].midiOptions.targetUuids,[mover.uuid]);assert.equal(args[1].midiOptions.workflowOptions.attackMode,"oneHanded");
  assert.equal(args[1].midiOptions.workflowOptions.sbmOpportunity.reactorUuid,reactor.uuid);assert.equal(args[2].configure,true);
  assert.equal(canvas.tokens.controlled.length,0);
});
test("weapon endpoint rejects a target moved after consent or a reaction spent elsewhere",async()=>{
  const {attackRequest,player,mover,actor,calls}=setup();game.user=player;const r=attackRequest();mover.x=200;
  assert.equal((await useOpportunity.call(ctx("gm"),r)).cancelled,true);mover.x=100;actor.nativeUsed=true;
  assert.equal((await useOpportunity.call(ctx("gm"),r)).cancelled,true);assert.equal(calls.length,0);
});
test("forged spent record cannot consume someone else's reaction",async()=>{
  setup();await assert.rejects(spendOpportunity.call(ctx("outsider"),{id:"fake"}),/inválido/);
});
test("a closed prompt resolves as refusal and never opens an attack",async()=>{
  const {reactor,player,calls}=setup();game.user=player;
  foundry.applications.api.DialogV2=class {addEventListener(name,cb){this.close=cb;}render(){this.close();}};
  assert.equal(await chooseOpportunity.call(ctx("gm"),{reactorUuid:reactor.uuid,moverName:"Enemy",choices:[]}),null);
  assert.equal(calls.length,0);
});
test("manual bypass is one-shot and API/teleport movement is not intercepted",()=>{
  const {mover,path}=setup();canvas.tokens.controlled=[mover.object];assert.equal(ignoreNextOpportunity(),true);
  const movement={method:"dragging",destination:path[1]};assert.equal(preOpportunityMove(mover,movement),undefined);
  assert.equal(preOpportunityMove(mover,{...movement,method:"api"}),undefined);
  assert.equal(preOpportunityMove(mover,{...movement,pending:{waypoints:[{...path[1],action:"teleport"}]}}),undefined);
});
test("originating user replays unobstructed movement; missing GM falls back with warning",async()=>{
  const {mover,path,actor,calls,notes}=setup();actor.nativeUsed=true;
  assert.equal(preOpportunityMove(mover,{method:"dragging",destination:path[1]}),false);
  await new Promise(r=>setTimeout(r,20));assert.equal(mover.x,300);assert.ok(calls.some(c=>c.move));
  game.users.activeGM=null;assert.equal(preOpportunityMove(mover,{method:"dragging",destination:path[0]}),undefined);assert.ok(notes.some(n=>n.includes("manualmente")));
});
test("pre-attack guard stops stale position; completed attack hook spends once through GM",async()=>{
  const {attackRequest,hooks,mover,reactor,socket}=setup();registerOpportunity(()=>{});const r=attackRequest();
  const workflow={workflowOptions:{sbmOpportunity:r},token:reactor.object,attackRoll:{}};
  assert.equal(hooks["midi-qol.preAttackRoll"](workflow),undefined);mover.x=200;assert.equal(hooks["midi-qol.preAttackRoll"](workflow),false);
  let sent;socket.executeAsUser=async(...args)=>{sent=args;};await hooks["midi-qol.AttackRollComplete"](workflow);
  assert.deepEqual(sent,["opportunitySpent","gm",{id:r.id}]);
});
