import { community } from './community.ts';
import { story } from './story.ts';
import { normalizeName } from './contribute.ts';
import type {Locale} from './i18n.ts';

type Game={id:string;title:string;editions:{rid:string;label:string;cores:string[];evidence:string[];patches:string[]}[]};
type Settings={patchFields:string[];games:Game[];urls:string[];guides:string[];base:string;modes:string[];locale:Locale};
export function startHub(){
  const root=document.querySelector<HTMLElement>('[data-community]')!;
  const {games,urls,guides,base,modes,locale,patchFields}:Settings=JSON.parse(root.dataset.community!);
  const t=community[locale], ai=story[locale];
  const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
  const form=el<HTMLFormElement>('draft-form');
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  const val=(name:string)=>field(name).value.trim();
  const output=el('output'), preview=output.querySelector('textarea')!;
  const params=new URLSearchParams(location.search);
  const read=(key:string)=>(params.get(key)??'').slice(0,160);
  const selected=()=>games.find(g=>g.id===val('vid'));
  const selectEdition=()=>{
    const edition=selected()?.editions.find(e=>e.rid===val('edition'));
    field('rid').value=edition?.rid??'';
    field('rid').readOnly=!!edition;
    el('cores').replaceChildren(...(edition?.cores??[]).map(c=>new Option(c,c)));
  };
  function chooseGame(){
    const game=selected();
    field('work').value=game?.title??'';
    field('work').readOnly=!!game;
    field('custom').value='';
    field('edition').replaceChildren(new Option(t.other,''),...(game?.editions??[]).map(e=>new Option(e.label+' · '+e.rid,e.rid)));
    selectEdition();
  }
  const resetOutput=()=>{
    output.hidden=true;
    el('feedback').textContent='';
    el('save').removeAttribute('href');
    el('send').removeAttribute('href');
  };
  function mode(){
    const key=val('mode');
    for(const part of form.querySelectorAll<HTMLElement>('[data-for]')){
      part.hidden=!part.dataset.for!.split(' ').includes(key)||('other' in part.dataset && !!selected());
    }
    const game=selected();
    form.querySelector<HTMLElement>('[data-work]')!.hidden=!!game;
    if(val('edition'))form.querySelector<HTMLElement>('[data-custom-rid]')!.hidden=true;
    el('form-hint').hidden=key!=='wish' && key!=='alias';
    const edition=['report','patch'].includes(key)?game?.editions.find(e=>e.rid===val('edition')):null;
    el('selected-game').textContent=game?[game.title,game.id,edition?.label,edition?.rid].filter(Boolean).join(' · '):'';
    el('method').textContent=key==='patch'||key==='engine'?ai.guide:'';
    el('note-label').textContent=key==='report'?t.notes:t.detail;
    el<HTMLAnchorElement>('guide').href=guides[modes.indexOf(key)];
    resetOutput();
  }
  if(modes.includes(read('mode'))) field('mode').value=read('mode');
  field('vid').value=read('vid');
  if(!selected())field('vid').value='';
  chooseGame();
  if(!selected())field('work').value=read('title');
  field('alias').value=read('alias').slice(0,100);
  if(read('rid') && selected()?.editions.some(e=>e.rid===read('rid'))){
    field('edition').value=read('rid');
    selectEdition();
  }
  field('platform').value=read('platform');
  const job=read('job');
  const knownJob=[...root.querySelectorAll<HTMLAnchorElement>('[data-job] a[href*="job="]')].find(link=>link.search===location.search);
  const context=knownJob && Object.hasOwn(t.kinds,job)?t.kinds[job as keyof typeof t.kinds]+' · '+read('context'):'';
  if(context) {
    const note=document.createElement('p');
    note.textContent=t.task+' · '+context.replace(/[a-f0-9]{40,}/gi,hash=>hash.slice(0,8)+'…');
    form.prepend(note);
  }
  mode();
  form.hidden=false;
  form.addEventListener('input',resetOutput);
  form.addEventListener('change',e=>{
    if(e.target===field('vid'))chooseGame();
    if(e.target===field('edition'))selectEdition();
    if(context && form.firstElementChild instanceof HTMLParagraphElement)
      form.firstElementChild.hidden=val('mode')!=='report'||val('vid')!==read('vid')||val('rid')!==read('rid');
    if(e.target===field('vid') || e.target===field('edition')){
      for(const k of ['emulator','emulator_version','status','notes'])field(k).value='';
    }
    mode();
  });
  function generate(agent:boolean){
    const key=val('mode'), index=modes.indexOf(key);
    const vid=val('vid')|| (key==='report'?val('custom'):'');
    const rid=['report','patch'].includes(key)?val('rid'):'';
    const labels:Record<string,string>={vid:'VNDB vID',rid:'VNDB rID',emulator:t.core,emulator_version:t.version,
      manager_version:'Manager',platform:t.system,architecture:t.arch,variant:t.variant,status:t.status,notes:t.notes};
    const values:Record<string,string>={vid,rid};
    const gaps:string[]=[];
    const lines=['# '+t.modes[index]+' · '+(val('work')||vid||t.unknown)];
    if(!val('work')&&!vid) gaps.push(t.title);
    if(context && key==='report' && vid===read('vid') && rid===read('rid'))lines.push(t.task+' · '+context);
    const url=new URL(urls[index]);
    if(key==='report'){
      for(const [k,label] of Object.entries(labels)){
        const v=values[k]??val(k);
        const valid=!!v && (k!=='vid'||/^v[1-9]\d*$/.test(v)) && (k!=='rid'||/^r[1-9]\d*$/.test(v));
        if(!valid)gaps.push(label);
        else url.searchParams.set(k,v);
        lines.push('- '+label+' · '+(v||t.unknown));
      }
      const web=val('platform')==='web';
      if((val('platform') && (web!==(val('architecture')==='wasm32')||web!==(val('variant')==='browser'))) ||
        (['windows','linux','macos'].includes(val('platform')) && val('variant')!=='desktop') ||
        (['android','ios','ohos'].includes(val('platform')) && val('variant')==='desktop')) gaps.push(t.system+' / '+t.arch+' / '+t.variant);
    } else {
      if(vid)lines.push(vid);
      if(rid)lines.push(rid);
      if(key==='alias'){
        if(!vid)gaps.push(t.pick);
        if(!val('alias'))gaps.push(t.newAlias);
        lines.push(t.newAlias+' · '+val('alias'));
      }
      if(['wish','patch'].includes(key)&&val('platform')) lines.push(t.system+' · '+val('platform'));
      if(val('notes'))lines.push(val('notes'));
      if(key==='patch'){
        if(!/^r[1-9]\d*$/.test(rid))gaps.push(t.rid);
        if(!val('notes'))gaps.push(t.detail);
        for(const [i,k] of ['credit','origin','permission','patchVersion'].entries()){
          if(!val(k))gaps.push(patchFields[i]);
          lines.push(patchFields[i]+' · '+(val(k)||t.unknown));
        }
        if(locale!=='ja') url.searchParams.set(locale==='zh-cn'?'summary_zh':'summary_en',lines.join('\n'));
      }else{
        url.searchParams.set('problem',lines.join('\n'));
        url.searchParams.set('category',key==='wish'?'Game / 游戏许愿 / ゲーム':key==='engine'?'Engine / 引擎支持 / エンジン':'Feature or improvement / 功能或改进 / 機能・改善');
        if(key==='wish' && val('platform'))url.searchParams.set('platform',val('platform'));
      }
    }
    if(selected())lines.push(new URL(base+'games/'+vid+'/'+(rid?'#'+rid:''),location.origin).href);
    if(agent){
      const task=key==='report'?0:key==='patch'?1:key==='engine'?2:null;
      lines.unshift(t.agent);
      const game=selected();
      if(game){
        lines.push(t.links);
        for(const e of game.editions.filter(e=>!rid||e.rid===rid)){
          lines.push([e.label,e.rid,...e.evidence,...e.patches].join(' / '));
        }
      }
      if(task!==null)lines.push(ai.tasks[task][1]);
      lines.push(new URL(guides[index],location.origin).href,ai.review);
    }
    preview.value=lines.join('\n');
    el('missing').textContent=gaps.length?t.incomplete+' · '+gaps.join(' / '):'';
    const send=el<HTMLAnchorElement>('send');
    send.hidden=!!gaps.length;
    send.href=url.href.length<7000?url.href:urls[index];
    if(url.href.length>=7000) el('feedback').textContent=t.copy+' → '+t.route;
    el<HTMLAnchorElement>('save').href='data:text/markdown;charset=utf-8,'+encodeURIComponent(preview.value);
    if(url.href.length<7000) el('feedback').textContent='';
    output.hidden=false;
    output.querySelector('h3')!.focus();
  }
  form.onsubmit=e=>{e.preventDefault(); generate(false)};
  el('ask').onclick=()=>generate(true);
  el('copy').onclick=async()=>{
    try {await navigator.clipboard.writeText(preview.value);el('feedback').textContent=t.copied}
    catch {preview.select();el('feedback').textContent=t.fallback}
  };
  const jobs=[...root.querySelectorAll<HTMLElement>('[data-job]')].sort((a,b)=>Number(a.dataset.kind==='alias')-Number(b.dataset.kind==='alias'));
  const filter=(key:string)=>el<HTMLInputElement>('filter-'+key).value;
  let limit=9;
  function refresh(){
    let count=0;
    for(const item of jobs){
      const d=item.dataset;
      const ok=(!filter('platform')||!d.platform||d.platform===filter('platform')) &&
        (!filter('kind')||d.kind===filter('kind')) &&
        (!filter('effort')||filter('effort')===(d.kind==='alias'?'short':'long')) &&
        normalizeName(d.search!).includes(normalizeName(filter('name')));
      item.hidden=!ok || ++count>limit;
    }
    el('count').textContent=count?t.task+' · '+count:t.empty;
    el('more').hidden=count<=limit;
  }
  el('tasks').oninput=()=>{limit=9;refresh()};
  el('more').onclick=()=>{limit+=12;refresh()};
  refresh();
  if(location.hash==='#tasks'||location.hash==='#draft') el(location.hash.slice(1)).scrollIntoView();
}
