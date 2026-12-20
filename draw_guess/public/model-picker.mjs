import {characterFamily} from './characters.mjs';
import {modelSource,chosenEffort,waitSeconds,effortChoices,compatibleKimiProfile,packyHy4Profile} from './reasoning.mjs';
export {modelSource} from './reasoning.mjs';
export function matchingModels(p,catalog,showText=false){
  const source=modelSource(p),family=characterFamily(p.characterId);
  return (catalog?.models||[]).filter(m=>m.source===source&&(!family||m.family===family)&&(m.id===p.model||m.gameDrawing&&(showText||m.vision)));
}
export function sameSetup(p,saved){return !!saved&&!p.apiKey&&!p.keySource&&p.provider===saved.provider&&p.baseUrl===saved.baseUrl&&p.model===saved.model&&chosenEffort(p)===chosenEffort(saved)&&waitSeconds(p)===waitSeconds(saved);}
export function connectionIssue(p){return p.provider!=='codex'&&/[{}]|%7[bd]/i.test(p.baseUrl||'')?'接口地址还是示例模板，请复制申请 Key 的平台提供的完整 Base URL；不能保留 {WorkspaceId}。':'';}
export function availableEfforts(p,catalog){
  const profile=packyHy4Profile(p)||compatibleKimiProfile(p)||catalog?.models?.find(m=>m.source===modelSource(p)&&m.id===p.model);
  return effortChoices(profile);
}
