import { ID, validEffect } from "./core.mjs";

let socket;
const moving = new Set(), bypass = new Set(), ignoreNext = new Set();
const tickets = new Map(), busyActors = new Map();
const uuid = t => t?.document?.uuid ?? t?.uuid;
const position = t => { const d = t?._source ?? t ?? {}; return {x:d.x,y:d.y,elevation:d.elevation ?? 0,level:d.level ?? null}; };
const same = (a,b) => a && b && Math.abs(a.x-b.x)<1.1 && Math.abs(a.y-b.y)<1.1
  && Math.abs((a.elevation??0)-(b.elevation??0))<0.001 && (a.level??null)===(b.level??null);
const escape = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const stamp = () => `${game.combat?.id}/${game.combat?.round}/${game.combat?.turn}`;
const activeGM = () => game.user.isGM && game.users.activeGM?.id===game.user.id;
const enabled = () => game.settings.get(ID,"opportunityEnabled");
const fail = message => { throw new Error(message); };
const timeout = (promise,ms) => new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error("AdO: tempo de resposta esgotado. O movimento permanece interrompido; confira o ataque antes de continuar.")),ms);
  Promise.resolve(promise).then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});
});

export function reactionCycle(actor, combat=game.combat) {
  if (!combat?.started || !Number.isInteger(combat.turn)) return null;
  const index=combat.turns?.findIndex(c=>c.actor?.uuid===actor.uuid) ?? -1;
  if (index<0) return null;
  return `${combat.id}_${combat.round-(combat.turn<index?1:0)}_${combat.turns[index].id}`;
}

export function movementExempt(token) {
  if (!token.actor) return true;
  const statuses=token.actor.statuses ?? new Set();
  if (["disengage","disengaged"].some(s=>statuses.has(s))) return true;
  // System identifiers and explicit flags work independently of display translations.
  return [...(token.actor.effects??[])].some(e=>validEffect(e,game.time.worldTime)
    && (e.flags?.[ID]?.noOpportunity || ["disengage","disengaged"].includes(e.system?.identifier)));
}

export function canReact(actor,allowTicket=null) {
  if(!actor) return false;
  const cycle=reactionCycle(actor);
  if (!cycle || actor.flags?.[ID]?.opportunityUsed===cycle || MidiQOL.hasUsedReaction(actor)) return false;
  if (["dead","unconscious","incapacitated","stunned","paralyzed","petrified"].some(s=>actor.statuses?.has(s))) return false;
  if (MidiQOL.checkIncapacitated(actor,false,false)) return false;
  const busy=busyActors.get(actor.uuid);
  if (busy && busy.cycle===cycle) return busy.id===allowTicket;
  if (busy) busyActors.delete(actor.uuid);
  return true;
}

export function reactionOwner(actor, users=game.users) {
  const owners=[...users].filter(u=>u.active && !u.isGM && actor.testUserPermission(u,"OWNER"));
  return owners.find(u=>u.character?.uuid===actor.uuid) ?? owners[0] ?? users.activeGM;
}

function sceneLength(value,unit,scene) {
  const normalize=u=>({feet:"ft",foot:"ft",pés:"ft",pes:"ft",meters:"m",metres:"m",metros:"m"})[String(u).toLowerCase()]??String(u).toLowerCase();
  const a=normalize(unit||"ft"),b=normalize(scene.grid.units);
  if (a===b) return value;
  if (a==="ft" && b==="m") return value*0.3;
  if (a==="m" && b==="ft") return value/0.3;
  return null;
}

export function meleeChoices(actor,scene) {
  const result=[];
  for (const item of actor.items??[]) {
    if (item.type!=="weapon" || item.system.equipped===false || item.system.quantity===0) continue;
    for (const activity of item.system.activities??[]) {
      if (!activity.attack || activity.attack.type?.classification==="spell"
        || !activity.validAttackTypes?.has("melee")) continue;
      const range=item.system.range??{};
      const reach=range.reach>0 ? sceneLength(Number(range.reach),range.units,scene) : sceneLength(5,"ft",scene);
      if (!(reach>0)) continue;
      const mode=item.system.properties?.has("two")?"twoHanded":"oneHanded";
      result.push({uuid:activity.uuid,label:`${item.name} — ${activity.name}`,reach,mode});
    }
  }
  return result;
}

// Reject malformed paths instead of replaying arbitrary document updates as the GM.
export function movementPath(token,movement) {
  const origin=position(token);
  const passed=movement.passed?.waypoints??[];
  const pending=movement.pending?.waypoints??[];
  const raw=[...passed,...pending];
  const start=raw.findLastIndex(p=>same(p,origin));
  const points=[origin,...(start>=0?raw.slice(start+1):raw),movement.destination];
  const path=[];
  for(const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.elevation??origin.elevation)) fail("AdO: caminho inválido.");
    const point={x:p.x,y:p.y,elevation:p.elevation??origin.elevation,level:p.level??origin.level,action:p.action};
    if (!same(path.at(-1),point)) path.push(point);
  }
  if(path.length>512) fail("AdO: caminho muito longo; divida o movimento.");
  return path;
}

export function samplePath(path,size,distance) {
  const result=[{...path[0],segment:0,t:0}];
  for(let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i];
    const steps=Math.max(1,Math.ceil(Math.max(Math.hypot(b.x-a.x,b.y-a.y)/size,Math.abs(b.elevation-a.elevation)/distance)*4));
    if(result.length+steps>4096) fail("AdO: caminho muito longo; divida o movimento.");
    for(let j=1;j<=steps;j++) {
      const t=j/steps;
      result.push({...b,x:Math.round(a.x+(b.x-a.x)*t),y:Math.round(a.y+(b.y-a.y)*t),
        elevation:a.elevation+(b.elevation-a.elevation)*t,segment:i,t});
    }
  }
  return result;
}

export function firstExit(samples,reach,measure) {
  let inside=measure(samples[0]);
  for(let i=1;i<samples.length;i++) {
    const next=measure(samples[i]);
    if(inside>=0 && inside<=reach+0.001 && next>reach+0.001) return {index:i-1,point:samples[i-1]};
    inside=next;
  }
  return null;
}

function distanceAt(reactor,mover,point) {
  const clone=mover.clone(position(point),{keepId:true,parent:mover.parent});
  const ghost=new CONFIG.Token.objectClass(clone);
  // Never draw or destroy this projection: destroying a same-ID Token could touch live vision sources.
  return MidiQOL.getDistance(reactor.object,ghost,{wallsBlock:false,includeCover:false,includeElevation:true});
}

function realEligible(reactor,mover,reach) {
  if(!reactor?.actor || !mover?.actor || reactor.parent?.id!==canvas.scene?.id || mover.parent?.id!==canvas.scene?.id) return false;
  if(reactor.disposition*mover.disposition!==-1 || movementExempt(mover)) return false;
  const distance=MidiQOL.getDistance(reactor.object,mover.object,{wallsBlock:true,includeCover:false,includeElevation:true});
  return distance>=0 && distance<=reach+0.001 && MidiQOL.canSee(reactor.object,mover.object,{forceVision:true});
}

async function ownedMover(context,request) {
  if(!activeGM() || !enabled()) fail("AdO: mestre ativo ou configuração mudou.");
  const mover=await fromUuid(request.tokenUuid),sender=game.users.get(context?.socketdata?.userId);
  if(!mover || !sender || !mover.testUserPermission(sender,"OWNER")) fail("AdO: sem permissão para mover esse token.");
  if(!game.combat?.started || mover.parent?.id!==game.combat.scene?.id || mover.parent?.id!==canvas.scene?.id) fail("AdO: o mestre precisa estar na cena do combate ativo.");
  return {mover,sender};
}

export async function planOpportunity(request) {
  const {mover,sender}=await ownedMover(this,request);
  if(!Array.isArray(request.path) || request.path.length<2 || request.path.length>512 || !same(position(mover),request.path[0])) fail("AdO: posição inicial mudou; tente novamente.");
  const path=movementPath(mover,{pending:{waypoints:request.path},destination:request.path.at(-1)});
  if(path.some(p=>p.level!==path[0].level || /teleport|forced/i.test(p.action??"")) || movementExempt(mover)) return {events:[]};
  const samples=samplePath(path,canvas.dimensions.size,canvas.dimensions.distance),events=[];
  for(const reactor of canvas.scene.tokens) {
    if(reactor.uuid===mover.uuid || reactor.disposition*mover.disposition!==-1 || !reactor.actor || !canReact(reactor.actor)) continue;
    const choices=meleeChoices(reactor.actor,canvas.scene), measured=new Map();
    const measure=p=>{if(!measured.has(p)) measured.set(p,distanceAt(reactor,mover,p));return measured.get(p);};
    for(const reach of new Set(choices.map(c=>c.reach))) {
      const exit=firstExit(samples,reach,measure);
      if(exit) events.push({...exit,reactorUuid:reactor.uuid,reactorPosition:position(reactor),reach});
    }
  }
  events.sort((a,b)=>a.index-b.index);
  for(const [id,t] of tickets) if(t.expires<Date.now()) tickets.delete(id);
  if(!events.length) return {events:[]};
  const id=foundry.utils.randomID();
  tickets.set(id,{id,moverUuid:mover.uuid,senderId:sender.id,stamp:stamp(),events,next:0,expires:Date.now()+600000});
  return {id,events:events.map(e=>({point:e.point}))};
}

function authorizedGM(context) {
  if(context?.socketdata?.userId!==game.users.activeGM?.id) fail("AdO: solicitação sem autorização do mestre ativo.");
}

// A real DialogV2 instance lets timeout also close the window: a late click cannot attack.
export async function chooseOpportunity(request) {
  authorizedGM(this);
  const reactor=await fromUuid(request.reactorUuid);
  if(!reactor?.actor?.testUserPermission(game.user,"OWNER") || reactor.parent?.id!==canvas.scene?.id) fail("AdO: abra a cena do combate para usar a reação.");
  return new Promise((resolve,reject)=>{
    let settled=false,timer;
    const finish=value=>{if(!settled){settled=true;clearTimeout(timer);resolve(value);}};
    const dialog=new foundry.applications.api.DialogV2({
      window:{title:`Ataque de oportunidade — ${reactor.name}`},
      content:`<p><strong>${escape(request.moverName)}</strong> está saindo do seu alcance. Usar sua reação para atacar?</p><select name="weapon">${request.choices.map(c=>`<option value="${escape(c.uuid)}">${escape(c.label)}</option>`).join("")}</select><p>Confirme que você pode perceber o inimigo e que não é movimento forçado, Desengajar ou outra exceção. Fecha em 45 segundos.</p>`,
      buttons:[{action:"attack",label:"Atacar",callback:(_event,button)=>button.form.elements.weapon.value},
        {action:"decline",label:"Não atacar",default:true,callback:()=>null}],
      submit:finish
    });
    dialog.addEventListener("close",()=>finish(null),{once:true});
    timer=setTimeout(()=>{finish(null);dialog.close();},45000);
    Promise.resolve(dialog.render({force:true})).catch(e=>{clearTimeout(timer);reject(e);});
  });
}

export async function useOpportunity(request) {
  authorizedGM(this);
  const reactor=await fromUuid(request.reactorUuid),mover=await fromUuid(request.tokenUuid);
  const choice=reactor?.actor && meleeChoices(reactor.actor,canvas.scene).find(c=>c.uuid===request.activityUuid && c.reach===request.reach);
  if(!choice || !reactor.actor.testUserPermission(game.user,"OWNER") || !canReact(reactor.actor,request.id)
    || stamp()!==request.stamp || !same(position(reactor),request.reactorPosition) || !same(position(mover),request.point)
    || !realEligible(reactor,mover,choice.reach)) return {cancelled:true};
  const controlled=[...canvas.tokens.controlled];
  reactor.object.control({releaseOthers:true});
  try {
    const workflow=await MidiQOL.completeActivityUse(choice.uuid,{midiOptions:{targetUuids:[mover.uuid],ignoreUserTargets:true,
      workflowOptions:{castUsesReaction:true,attackMode:choice.mode,sbmOpportunity:request}}},{configure:true},{});
    return {rolled:Boolean(workflow?.attackRoll),cancelled:Boolean(workflow?.aborted || workflow?.abort),unknown:!workflow};
  } finally {
    if(canvas.tokens.controlled.length===1 && canvas.tokens.controlled[0]===reactor.object) {
      reactor.object.release();
      for(const token of controlled) if(token.scene?.id===canvas.scene?.id || token.document?.parent?.id===canvas.scene?.id) token.control({releaseOthers:false});
    }
  }
}

export async function spendOpportunity(request) {
  if(!activeGM()) return;
  const ticket=tickets.get(request.id);
  if(!ticket || ticket.ownerId!==this?.socketdata?.userId || !ticket.attackerUuid) fail("AdO: registro de reação inválido.");
  if(ticket.spent) return;
  if(ticket.spending) return ticket.spending;
  ticket.spending=(async()=>{
    const reactor=await fromUuid(ticket.attackerUuid);
    if(!reactor?.actor || reactionCycle(reactor.actor)!==ticket.cycle) return;
    await reactor.actor.setFlag(ID,"opportunityUsed",ticket.cycle);
    if(!MidiQOL.hasUsedReaction(reactor.actor)) await MidiQOL.setReactionUsed(reactor.actor);
    busyActors.delete(reactor.actor.uuid);
    ticket.spent=true;
  })();
  try {await ticket.spending;} finally {delete ticket.spending;}
}

export async function resolveOpportunity(request) {
  const {mover,sender}=await ownedMover(this,request);
  const ticket=tickets.get(request.id);
  if(!ticket || ticket.senderId!==sender.id || ticket.moverUuid!==mover.uuid || ticket.expires<Date.now()
    || ticket.stamp!==stamp() || ticket.next!==request.index) fail("AdO: movimento ou turno mudou; tente novamente.");
  const event=ticket.events[ticket.next++],reactor=await fromUuid(event.reactorUuid);
  if(!same(position(mover),event.point) || !same(position(reactor),event.reactorPosition)) fail("AdO: posição mudou; confira o movimento.");
  if(!canReact(reactor.actor) || !realEligible(reactor,mover,event.reach)) return {stop:false};
  const choices=meleeChoices(reactor.actor,canvas.scene).filter(c=>c.reach===event.reach);
  if(!choices.length) return {stop:false};
  const owner=reactionOwner(reactor.actor),cycle=reactionCycle(reactor.actor);
  busyActors.set(reactor.actor.uuid,{cycle,id:ticket.id});
  let uncertain=false;
  try {
    const selected=await timeout(socket.executeAsUser("opportunityChoose",owner.id,{reactorUuid:reactor.uuid,moverName:mover.name,choices}),55000);
    if(ticket.stamp!==stamp() || !same(position(mover),event.point) || !same(position(reactor),event.reactorPosition)) return {stop:true};
    if(!choices.some(c=>c.uuid===selected)) return {stop:false};
    if(ticket.stamp!==stamp() || !same(position(mover),event.point) || !same(position(reactor),event.reactorPosition)
      || MidiQOL.hasUsedReaction(reactor.actor) || !realEligible(reactor,mover,event.reach)) return {stop:true};
    ticket.ownerId=owner.id;ticket.attackerUuid=reactor.uuid;ticket.cycle=cycle;
    const attack={id:ticket.id,reactorUuid:reactor.uuid,tokenUuid:mover.uuid,activityUuid:selected,reach:event.reach,
      point:position(mover),reactorPosition:position(reactor),stamp:ticket.stamp};
    const pending=socket.executeAsUser("opportunityUse",owner.id,attack);
    uncertain=true;
    const result=await timeout(pending,100000);
    uncertain=Boolean(result?.unknown);
    if(result?.rolled && !ticket.spent) await spendOpportunity.call({socketdata:{userId:owner.id}},{id:ticket.id});
    return {stop:true};
  } finally {
    if(uncertain && !ticket.spent) busyActors.set(reactor.actor.uuid,{cycle,id:ticket.id});
    else busyActors.delete(reactor.actor.uuid);
  }
}

export function registerOpportunitySocket(shared) {
  socket=shared;
  for(const [name,handler] of Object.entries({opportunityPlan:planOpportunity,opportunityResolve:resolveOpportunity,
    opportunityChoose:chooseOpportunity,opportunityUse:useOpportunity,opportunitySpent:spendOpportunity})) socket.register(name,handler);
}

export function ignoreNextOpportunity() {
  if(canvas.tokens.controlled.length!==1) {ui.notifications.warn("Selecione um único token para ignorar seu próximo movimento.");return false;}
  const key=uuid(canvas.tokens.controlled[0]);
  if(ignoreNext.has(key)) {ignoreNext.delete(key);ui.notifications.info("AdO: próximo movimento voltará a ser verificado.");}
  else {ignoreNext.add(key);ui.notifications.info("AdO: próximo movimento deste token será ignorado (movimento forçado ou exceção).");}
  return true;
}

export function initializeOpportunity() {
  game.settings.register(ID,"opportunityEnabled",{name:"Oferecer ataques de oportunidade",hint:"Interrompe movimentos manuais ao sair do alcance e pergunta ao dono do atacante. Requer mestre na cena e combate iniciado. Shift+O ignora o próximo movimento do token selecionado.",scope:"world",config:true,type:Boolean,default:false});
  game.keybindings.register(ID,"ignoreOpportunity",{name:"AdO: ignorar próximo movimento do token",hint:"Para movimento forçado, Desengajar sem efeito ou outra exceção. Pressione de novo para cancelar.",editable:[{key:"KeyO",modifiers:["SHIFT"]}],onDown:ignoreNextOpportunity});
}

async function processMovement(token,path,movement,operation) {
  const gm=game.users.activeGM.id;
  const turn=stamp();
  let expected=position(token);
  const plan=await timeout(socket.executeAsUser("opportunityPlan",gm,{tokenUuid:token.uuid,path}),20000);
  let segment=1;
  const move=async points=>{
    if(stamp()!==turn || !same(position(token),expected)) fail("AdO: posição ou turno mudou; continue o movimento manualmente.");
    if(!points.length) return;
    bypass.add(token.uuid);
    try {
      await token.move(points,{animate:operation.animate,animation:operation.animation,method:movement.method,constrainOptions:movement.constrainOptions,
        measureOptions:movement.measureOptions,terrainOptions:movement.terrainOptions,autoRotate:movement.autoRotate,showRuler:movement.showRuler});
    } finally {bypass.delete(token.uuid);}
    if(!same(position(token),points.at(-1))) fail("AdO: o caminho foi interrompido. Confira a posição antes de continuar.");
    expected=position(token);
  };
  for(let i=0;i<plan.events.length;i++) {
    const point=plan.events[i].point,points=[];
    while(segment<point.segment) points.push(path[segment++]);
    if(!same(position(token),point)) points.push({...position(point),action:point.action});
    await move(points);
    const result=await timeout(socket.executeAsUser("opportunityResolve",gm,{tokenUuid:token.uuid,id:plan.id,index:i}),160000);
    if(result.stop) {ui.notifications.info("AdO: movimento interrompido. Resolva o ataque e continue o deslocamento manualmente.");return;}
  }
  await move(path.slice(segment));
}

export function preOpportunityMove(token,movement,operation={}) {
  if(bypass.has(token.uuid) || !enabled() || !game.combat?.started || !["dragging","keyboard","hud"].includes(movement.method)) return;
  if(moving.has(token.uuid)) return false;
  if(ignoreNext.delete(token.uuid) || movementExempt(token)) return;
  if(!socket || !game.users.activeGM) {ui.notifications.warn("AdO: mestre conectado e socketlib são necessários; resolva manualmente.");return;}
  let path;
  try {path=movementPath(token,movement);} catch(e) {ui.notifications.error(e.message);return false;}
  if(path.length<2 || path.some(p=>p.level!==path[0].level || /teleport|forced/i.test(p.action??""))) return;
  moving.add(token.uuid);
  // preMoveToken is synchronous. Reject first, then replay permitted segments as the ORIGINAL user.
  setTimeout(()=>processMovement(token,path,movement,operation).catch(e=>{console.error(ID,e);ui.notifications.error(e.message);})
    .finally(()=>moving.delete(token.uuid)),0);
  return false;
}

export function registerOpportunity(report) {
  Hooks.on("preMoveToken",preOpportunityMove);
  Hooks.on("midi-qol.preAttackRoll",workflow=>{
    const request=workflow.workflowOptions?.sbmOpportunity;
    if(!request) return;
    const reactor=canvas.scene.tokens.get(request.reactorUuid.split(".").at(-1));
    const mover=canvas.scene.tokens.get(request.tokenUuid.split(".").at(-1));
    if(stamp()!==request.stamp || uuid(workflow.token)!==request.reactorUuid || !same(position(reactor),request.reactorPosition)
      || !same(position(mover),request.point) || !realEligible(reactor,mover,request.reach)) {
      ui.notifications.warn("AdO: posição ou turno mudou. O ataque foi cancelado.");return false;
    }
  });
  Hooks.on("midi-qol.AttackRollComplete",workflow=>{
    const request=workflow.workflowOptions?.sbmOpportunity;
    if(request && workflow.attackRoll && socket && game.users.activeGM)
      return socket.executeAsUser("opportunitySpent",game.users.activeGM.id,{id:request.id}).catch(report);
  });
}
