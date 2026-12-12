import { ID, normalize, bonusOptions } from "./core.mjs";
import { registerOpportunitySocket } from "./opportunity.mjs";

export const PREY_NAMES = {
  parent: ["Hunter's Prey", "Presa do Caçador", "Presa do Predador", "El cazador y la presa", "Proie du chasseur", "Beute des Jägers", "Preda del cacciatore"],
  slayer: ["Colossus Slayer", "Assassino de Colossos", "Matador de Colossos", "Caçador de Colossos", "Azote de colosos", "Goût du sang", "Kolossschlächter", "Sterminatore di colossi"]
};
const names = Object.fromEntries(Object.entries(PREY_NAMES).map(([k,v])=>[k,new Set(v.map(normalize))]));
for (const parent of PREY_NAMES.parent) for (const slayer of PREY_NAMES.slayer) names.slayer.add(normalize(`${parent}: ${slayer}`));
const snapshots = new WeakMap();
let socket;
let queue = Promise.resolve();

export function preyKind(item) {
  if (item?.type !== "feat" || item.system?.disabled) return null;
  const selected = item.flags?.[ID]?.fighting;
  if (selected === "colossus") return "slayer";
  if (selected && selected !== "auto") return null;
  const keys = [item.system?.identifier,item.name].map(v=>normalize(v).replace(/(?:2014|2024)$/, ""));
  return keys.some(k=>names.slayer.has(k)) ? "slayer" : keys.some(k=>names.parent.has(k)) ? "parent" : null;
}

export function preyFeature(actor) {
  const items = [...(actor?.items ?? [])].filter(i=>preyKind(i));
  return items.find(i=>preyKind(i)==="slayer") ?? items[0] ?? null;
}

export function wounded(actor) {
  const hp = actor?.system?.attributes?.hp;
  return Number.isFinite(hp?.value) && Number.isFinite(hp?.max) && hp.max > 0 && hp.value < hp.max;
}

export function turnStamp(combat = game.combat) {
  if (!combat?.started || !combat.uuid || !combat.id || !combat.combatant?.id
    || !Number.isInteger(combat.round) || !Number.isInteger(combat.turn)) return null;
  return { combatUuid:combat.uuid, key:`${combat.id}_${combat.round}_${combat.turn}_${combat.combatant.id}` };
}

export function preyCandidate(workflow, target) {
  if (!snapshots.has(workflow)) {
    const weaponAttack = workflow.item?.type === "weapon" && Boolean(workflow.activity?.attack)
      && workflow.activity.attack.type?.classification !== "spell";
    const feature = weaponAttack ? preyFeature(workflow.actor) : null;
    snapshots.set(workflow, feature ? { feature, wounded:wounded(target.actor), targetUuid:target.document?.uuid ?? target.uuid,
      stamp:turnStamp(), messageUuid:workflow.chatCard?.uuid ?? workflow.itemCardUuid } : null);
  }
  const candidate = snapshots.get(workflow);
  if (!candidate?.wounded || candidate.targetUuid !== (target.document?.uuid ?? target.uuid)) return null;
  return candidate;
}

export async function selectPrey(candidate) {
  if (preyKind(candidate.feature) === "slayer") return true;
  if (preyKind(candidate.feature) !== "parent") return false;
  const answer = await foundry.applications.api.DialogV2.confirm({
    window:{title:"Hunter's Prey / Presa do Caçador"},
    content:"<p>Você escolheu <strong>Colossus Slayer / Assassino de Colossos</strong> como opção desta característica?</p><p>Sim habilita o 1d8 automático. Não desativa esta automação para Horde Breaker ou outra opção. Você pode mudar depois pelo botão Combate na característica.</p>",
    yes:{label:"Sim: Assassino de Colossos"},no:{label:"Não: outra opção"},rejectClose:false
  });
  if (answer === null || answer === undefined) return false;
  await candidate.feature.setFlag(ID,"fighting",answer ? "colossus" : "off");
  return answer === true;
}

// A single active GM serializes claims from all players. Sender identity comes from
// socketlib's handler context, never from a user-supplied request argument.
export function handlePreyUsage(request) {
  const sender = this?.socketdata?.userId;
  const run = queue.then(()=>changeUsage(request,sender));
  queue = run.catch(()=>{});
  return run;
}

async function changeUsage(request, senderId) {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) throw new Error("O mestre ativo mudou; tente novamente.");
  const actor = await fromUuid(request.actorUuid);
  const sender = game.users.get(senderId);
  if (!actor || !sender || !actor.testUserPermission(sender,"OWNER")) throw new Error("Sem permissão para usar a característica desse atacante.");
  const combat = await fromUuid(request.combatUuid);
  const stamp = turnStamp(combat);
  if (typeof request.key !== "string" || !/^[A-Za-z0-9_-]+$/.test(request.key)
    || typeof request.workflow !== "string" || request.workflow.length > 256) throw new Error("Registro de turno inválido.");
  const record = actor.flags?.[ID]?.preyUses?.[request.key];
  const same = record?.workflow === request.workflow && record?.targetUuid === request.targetUuid;
  if (request.release) {
    if (same && record.senderId === senderId) await actor.update({[`flags.${ID}.preyUses.-=${request.key}`]:null});
    return false;
  }
  if (record) return same ? {allowed:true,fresh:false} : null;
  if (!stamp || stamp.key !== request.key || stamp.combatUuid !== request.combatUuid) return false;
  const feature = preyFeature(actor);
  const item = await fromUuid(request.itemUuid);
  const target = await fromUuid(request.targetUuid);
  if (preyKind(feature) !== "slayer" || item?.type !== "weapon" || item.actor?.uuid !== actor.uuid || !wounded(target?.actor)) return false;
  await actor.setFlag(ID,`preyUses.${request.key}`, {workflow:request.workflow,targetUuid:request.targetUuid,senderId});
  return {allowed:true,fresh:true};
}

export function registerPreySocket() {
  if (socket || !globalThis.socketlib) return;
  socket = socketlib.registerModule(ID);
  socket.register("preyUsage",handlePreyUsage);
  registerOpportunitySocket(socket);
}

async function usage(request) {
  const gm = game.users.activeGM;
  if (!gm || !socket) throw new Error("Assassino de Colossos requer mestre conectado e socketlib ativo.");
  return socket.executeAsUser("preyUsage",gm.id,request);
}

export async function preyRoll(workflow, candidate) {
  if (!candidate?.stamp) {
    ui.notifications.warn("Assassino de Colossos: inicie o combate no rastreador para controlar uma vez por turno. Fora do combate, role o bônus manualmente.");
    return null;
  }
  if (!await selectPrey(candidate) || workflow.abort || workflow.aborted) return null;
  if (!candidate.messageUuid) throw new Error("Assassino de Colossos: cartão de ataque não encontrado.");
  const request = { ...candidate.stamp, actorUuid:workflow.actor.uuid, itemUuid:workflow.item.uuid,
    targetUuid:candidate.targetUuid, workflow:`${candidate.messageUuid}/${workflow.id ?? candidate.messageUuid}` };
  const options = bonusOptions({name:"Colossus Slayer / Assassino de Colossos",damageType:"inherit"},workflow);
  options[ID] = true;
  const claim = await usage(request);
  if (!claim?.allowed) return null;
  try {
    const roll = new CONFIG.Dice.DamageRoll("1d8",workflow.actor.getRollData(),options);
    await roll.evaluate();
    if (workflow.abort || workflow.aborted) {
      if (claim.fresh) await usage({...request,release:true});
      return null;
    }
    return {roll,request,fresh:claim.fresh};
  } catch(error) { if (claim.fresh) await usage({...request,release:true}); throw error; }
}

export async function releasePrey(claim) {
  if (claim?.fresh) await usage({...claim.request,release:true});
}
