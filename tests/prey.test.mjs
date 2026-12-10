import test from "node:test";
import assert from "node:assert/strict";
import { ID } from "../scripts/core.mjs";
import { PREY_NAMES, preyKind, wounded, turnStamp, handlePreyUsage, registerPreySocket } from "../scripts/prey.mjs";
globalThis.Hooks={once(){}};
const {addBonus}=await import("../scripts/main.mjs");
let sequence=0;
function setup({name="Colossus Slayer",hp=8,max=20}={}) {
  const notices=[];
  globalThis.ui={notifications:{warn:t=>notices.push(t),info(){}}};
  const feature={uuid:"Actor.c.Item.prey",type:"feat",name,system:{},flags:{},async setFlag(scope,key,value){(this.flags[scope]??={})[key]=value;}};
  const actor={uuid:"Actor.c",name:"Ranger",items:[feature],effects:[],flags:{},getRollData:()=>({}),testUserPermission:u=>["player","gm"].includes(u.id),
    async setFlag(scope,key,value){const [root,entry]=key.split(".");((this.flags[scope]??={})[root]??={})[entry]=structuredClone(value);},
    async update(data){for(const key of Object.keys(data)){const entry=key.split("-=")[1];delete this.flags[ID].preyUses[entry];}}};
  const targetActor={uuid:"Actor.t",system:{attributes:{hp:{value:hp,max,temp:0}}},effects:[]};
  const target={document:{uuid:"Scene.s.Token.t"},actor:targetActor};
  const item={uuid:"Actor.c.Item.weapon",type:"weapon",actor};
  const combat={uuid:"Combat.fight",id:"fight",started:true,round:1,turn:0,combatant:{id:"turnA"}};
  globalThis.game={user:{id:"gm",isGM:true},users:{activeGM:{id:"gm"},get:id=>({id})},combat,time:{worldTime:1}};
  const docs=new Map([[actor.uuid,actor],[item.uuid,item],[target.document.uuid,{actor:targetActor}],[combat.uuid,combat]]);
  globalThis.fromUuid=async uuid=>docs.get(uuid);
  globalThis.MidiQOL={configSettings:()=>({autoCheckHit:"all"})};
  globalThis.CONFIG={Dice:{DamageRoll:class {constructor(formula,data,options){Object.assign(this,{formula,options});}async evaluate(){return this;}}}};
  globalThis.foundry={applications:{api:{DialogV2:{confirm:async()=>true}}}};
  const next=()=>({id:`attack${++sequence}`,chatCard:{uuid:`ChatMessage.card${sequence}`},actor,item,activity:{attack:{type:{classification:"weapon"}},actionType:"mwak"},
    targets:new Set([target]),hitTargets:new Set([target]),damageRolls:[{options:{type:"piercing"}}],bonusDamageRolls:[],
    async setBonusDamageRolls(rolls){this.bonusDamageRolls=rolls;}});
  return {actor,feature,item,target,targetActor,combat,notices,next,workflow:next()};
}
globalThis.socketlib={registerModule:()=>({register(){},executeAsUser:async(name,id,request)=>handlePreyUsage.call({socketdata:{userId:"player"}},request)})};
registerPreySocket();
const bonus=w=>w.bonusDamageRolls.filter(r=>r.options?.flavor?.includes("Colossus"));

test("recognized translations distinguish parent choice and standalone slayer",()=>{
  assert.equal(preyKind({type:"feat",name:"Presa do Caçador: Assassino de Colossos"}),"slayer");
  assert.equal(preyKind({type:"feat",name:"Hunter's Prey (Colossus Slayer)"}),"slayer");
  for(const [kind,names] of Object.entries(PREY_NAMES))for(const name of names){assert.equal(preyKind({type:"feat",name}),kind);assert.equal(preyKind({type:"feat",name:"Custom",system:{identifier:name}}),kind);}
  for(const name of ["Horde Breaker","Superior Hunter's Prey","Hunter's Mark"])assert.equal(preyKind({type:"feat",name}),null);
  assert.equal(preyKind({type:"feat",name:"Colossus Slayer",flags:{[ID]:{fighting:"off"}}}),null);
});
test("wounded means below maximum; temporary HP do not affect eligibility",()=>{
  for(const [value,max,expected] of [[20,20,false],[21,20,false],[19,20,true],[0,20,true],[8,undefined,false]]){
    assert.equal(wounded({system:{attributes:{hp:{value,max,temp:100}}}}),expected);
  }
});
test("first hit adds 1d8, second hit against another victim cannot repeat in same turn",async()=>{
  const {workflow,next,target}=setup();await addBonus(workflow);assert.equal(bonus(workflow)[0].formula,"1d8");assert.equal(bonus(workflow)[0].options.type,"piercing");
  const second=next();second.targets=new Set([{...target,document:{uuid:"Scene.s.Token.other"}}]);second.hitTargets=new Set(second.targets);
  await addBonus(second);assert.equal(bonus(second).length,0);
});
test("opportunity attack in another creature's turn gets a separate use, then resets next round",async()=>{
  const {workflow,next,combat}=setup();await addBonus(workflow);
  combat.turn=1;combat.combatant.id="enemy";const opportunity=next();await addBonus(opportunity);assert.equal(bonus(opportunity).length,1);
  const secondOpportunity=next();await addBonus(secondOpportunity);assert.equal(bonus(secondOpportunity).length,0);
  combat.round=2;combat.turn=0;combat.combatant.id="turnA";const third=next();await addBonus(third);assert.equal(bonus(third).length,1);
});
test("rewinding a consumed turn does not grant another use",async()=>{
  const {workflow,next,combat}=setup();await addBonus(workflow);combat.turn=1;combat.combatant.id="enemy";await addBonus(next());
  combat.turn=0;combat.combatant.id="turnA";const repeat=next();await addBonus(repeat);assert.equal(bonus(repeat).length,0);
});
test("simultaneous player workflows serialize to one claim",async()=>{
  const {workflow,next}=setup();const other=next();await Promise.all([addBonus(workflow),addBonus(other)]);assert.equal(bonus(workflow).length+bonus(other).length,1);
});
test("HP snapshot prevents full-health first hit from qualifying on a later damage reroll",async()=>{
  const {workflow,targetActor,next}=setup({hp:20});await addBonus(workflow);targetActor.system.attributes.hp.value=10;
  workflow.damageRolls=[{options:{type:"piercing"}}];await addBonus(workflow);assert.equal(bonus(workflow).length,0);
  const second=next();await addBonus(second);assert.equal(bonus(second).length,1);
});
for(const reason of ["miss","fumble","spell","nonattack","targetOwnsFeature","optOut"]){
  test(`no use spent on ${reason}`,async()=>{
    const {workflow,actor,feature,targetActor}=setup();
    if(reason==="miss")workflow.hitTargets.clear();if(reason==="fumble")workflow.isFumble=true;
    if(reason==="spell")workflow.item={...workflow.item,type:"spell"};if(reason==="nonattack")delete workflow.activity.attack;
    if(reason==="targetOwnsFeature"){actor.items=[];targetActor.items=[feature];}
    if(reason==="optOut")feature.flags[ID]={fighting:"off"};
    await addBonus(workflow);assert.equal(bonus(workflow).length,0);assert.equal(actor.flags[ID]?.preyUses,undefined);
  });
}
test("manual hits still require successful attack confirmation",async()=>{
  const {workflow,actor}=setup();MidiQOL.configSettings=()=>({autoCheckHit:"none"});workflow.hitTargets.clear();foundry.applications.api.DialogV2.confirm=async()=>false;
  await addBonus(workflow);assert.equal(bonus(workflow).length,0);assert.equal(actor.flags[ID]?.preyUses,undefined);
});
test("generic Hunter's Prey choice is saved and does not imply Horde Breaker",async()=>{
  const {workflow,feature}=setup({name:"Presa do Caçador"});await addBonus(workflow);assert.equal(feature.flags[ID].fighting,"colossus");assert.equal(bonus(workflow).length,1);
  const other=setup({name:"Hunter's Prey"});foundry.applications.api.DialogV2.confirm=async()=>false;await addBonus(other.workflow);
  assert.equal(other.feature.flags[ID].fighting,"off");assert.equal(bonus(other.workflow).length,0);
});
test("critical, repeated hook and damage reroll preserve other bonuses and the same turn usage",async()=>{
  const {workflow,actor}=setup();workflow.isCritical=true;const other={options:{type:"fire"}};workflow.bonusDamageRolls=[other];
  await addBonus(workflow);const first=bonus(workflow)[0];await addBonus(workflow);assert.equal(bonus(workflow)[0],first);assert.equal(first.options.isCritical,true);
  workflow.damageRolls=[{options:{type:"slashing"}}];await addBonus(workflow);assert.equal(bonus(workflow).length,1);assert.notEqual(bonus(workflow)[0],first);
  assert.equal(workflow.bonusDamageRolls[0],other);assert.equal(Object.keys(actor.flags[ID].preyUses).length,1);
});
test("failed append returns a fresh reservation; a failed reroll cannot free a previously used turn",async()=>{
  const {workflow,next,actor}=setup();workflow.setBonusDamageRolls=async()=>{throw Error("append failed");};
  await assert.rejects(()=>addBonus(workflow),/append failed/);assert.equal(Object.keys(actor.flags[ID].preyUses).length,0);
  const second=next();await addBonus(second);second.damageRolls=[{options:{type:"piercing"}}];second.setBonusDamageRolls=workflow.setBonusDamageRolls;
  await assert.rejects(()=>addBonus(second),/append failed/);assert.equal(Object.keys(actor.flags[ID].preyUses).length,1);
  const third=next();await addBonus(third);assert.equal(bonus(third).length,0);
});
test("persisted flags block another client after workflow reconstruction",async()=>{
  const {workflow,next}=setup();await addBonus(workflow);const reconstructed=next();await addBonus(reconstructed);assert.equal(bonus(reconstructed).length,0);
});
test("without combat no automatic once-per-turn bonus is guessed",async()=>{
  const {workflow,notices}=setup();game.combat.started=false;assert.equal(turnStamp(),null);await addBonus(workflow);assert.equal(bonus(workflow).length,0);assert.equal(notices.length,1);
});
test("GM rejects spoofed actor ownership and changed turns",async()=>{
  const {actor,item,target,combat}=setup();const stamp=turnStamp();const request={...stamp,actorUuid:actor.uuid,itemUuid:item.uuid,targetUuid:target.document.uuid,workflow:"test"};
  await assert.rejects(()=>handlePreyUsage.call({socketdata:{userId:"outsider"}},request),/permissão/);
  combat.turn=2;assert.equal(await handlePreyUsage.call({socketdata:{userId:"player"}},request),false);
});
