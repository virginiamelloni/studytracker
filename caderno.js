// ─── CADERNO DE ERROS POR DISPOSITIVO (FSRS) ──────────────────────────────────
// Cada item é um dispositivo em que houve erro (norma + artigo/inciso), com agenda de revisão pelo FSRS
// (biblioteca ts-fsrs 5.4.2, MIT, em vendor/). O erro em si conta como a primeira avaliação ("Errei"),
// então o item aparece para revisão no dia seguinte. Errar de novo o mesmo dispositivo não cria item novo:
// registra uma reincidência e devolve a revisão para o dia seguinte.
// Estado local em S.caderno[id] = {id, disc, norma, ref, nota, causa, origem, sid, card, h, c, u, x}
//   card = estado FSRS serializado; h = histórico [{r: nota 1 a 4, d: data, o: 'erro' ou 'duvida' quando veio de questão}]
//   c = criado em (ms); u = alterado em (ms); x = excluído (exclusão lógica, para sincronizar entre aparelhos)
// Sincroniza com a tabela review_items do Supabase; se a tabela não existir, tudo segue local.

const CAD_KEY = 'study-tracker-concursos-v2-caderno';
const CAD_SQL = `create table if not exists review_items (
  id text primary key,
  discipline text not null,
  norma text not null,
  ref text not null default '',
  nota text default '',
  causa text default '',
  origem text default '',
  session_id bigint,
  card jsonb not null,
  due date,
  hist jsonb default '[]'::jsonb,
  created_ms bigint,
  updated_ms bigint,
  deleted boolean default false
);
create index if not exists review_items_due on review_items (due) where not deleted;
alter table review_items enable row level security;
drop policy if exists "anon_all_review" on review_items;
create policy "anon_all_review" on review_items
  for all to anon using (true) with check (true);`;

// Sugestões para o campo Norma (texto livre; a lista só agiliza a digitação)
const CAD_NORMAS = ['LGPD (Lei 13.709/2018)','Res. CD/ANPD 1/2021','Res. CD/ANPD 2/2022','Res. CD/ANPD 4/2023','Res. CD/ANPD 15/2024','Res. CD/ANPD 18/2024','Res. CD/ANPD 19/2024','CF/88','Lei 9.784/1999','Lei 13.848/2019','Lei 12.965/2014 (Marco Civil)','Lei 12.527/2011 (LAI)','Lei 8.112/1990','Lei 14.133/2021','Lei 8.429/1992','Lei 12.846/2013','Lei 15.211/2025 (ECA Digital)','Res. CD/ANPD 32/2026','Lei 15.352/2026 (ANPD)','Lei 9.986/2000','Decreto 12.881/2026 (Estrutura da ANPD)','Decreto 12.880/2026 (Regulamento do ECA Digital)','Decreto 8.771/2016'];
// Texto oficial: Planalto para leis, decretos e CF; página de regulamentações da ANPD para as resoluções.
// Endereços conferidos em 02/12/2026. A âncora #artN leva ao artigo quando a página a tiver; se não tiver, abre no início.
const CAD_PLANALTO = 'https://www.planalto.gov.br/ccivil_03/';
const CAD_OFICIAL = {
  'lgpd':'_ato2015-2018/2018/lei/l13709compilado.htm','cf88':'constituicao/constituicao.htm',
  'lei-9784':'leis/l9784.htm','lei-13848':'_ato2019-2022/2019/lei/l13848.htm','mci':'_ato2011-2014/2014/lei/l12965.htm',
  'lai':'_ato2011-2014/2011/lei/l12527.htm','eca-digital':'_ato2023-2026/2025/lei/l15211.htm','lei-15352':'_ato2023-2026/2026/lei/l15352.htm',
  'lei-9986':'LEIS/L9986.htm','decreto-12881':'_ato2023-2026/2026/decreto/d12881.htm','decreto-12880':'_ato2023-2026/2026/decreto/d12880.htm',
  'decreto-8771':'_ato2015-2018/2016/decreto/d8771.htm','lei-8112':'leis/l8112cons.htm','lei-14133':'_ato2019-2022/2021/lei/l14133.htm',
  'lei-8429':'leis/l8429.htm','lei-12846':'_ato2011-2014/2013/lei/l12846.htm'
};
const CAD_ANPD_REGS = 'https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd';
// Link "anotado": acervo de Paulo Higa (higa.me/notas), que reproduz o texto oficial com âncora por artigo.
// Fonte de leitura rápida, não oficial: o texto certificado continua sendo o do DOU e do Planalto.
const CAD_TEXTO_BASE = 'https://higa.me/notas/normas/';
const CAD_RES_SLUGS = {1:'rfis-anpd',2:'resolucao-anpd-2',4:'rdos-anpd',15:'rcis-anpd',18:'resolucao-anpd-18',19:'rtid-anpd',32:'resolucao-anpd-32',33:'resolucao-anpd-33'};
const CAD_SLUGS = [
  [/eca digital|15 ?211/,'eca-digital'],[/\blgpd\b|13 ?709/,'lgpd'],[/\bcf ?\/ ?88\b|constituicao/,'cf88'],
  [/9 ?784/,'lei-9784'],[/13 ?848/,'lei-13848'],[/12 ?965|marco civil/,'mci'],[/12 ?527|\blai\b/,'lai'],
  [/15 ?352/,'lei-15352'],[/9 ?986/,'lei-9986'],[/12 ?881/,'decreto-12881'],[/12 ?880/,'decreto-12880'],[/8 ?771/,'decreto-8771'],
  [/8 ?112/,'lei-8112'],[/14 ?133/,'lei-14133'],[/8 ?429/,'lei-8429'],[/12 ?846/,'lei-12846']
];
// Normas sem página no acervo anotado
const CAD_SEM_ANOTADO = ['lei-8112','lei-14133','lei-8429','lei-12846'];
// Códigos curtos aceitos na importação, para as skills não precisarem repetir o rótulo inteiro
const CAD_CAUSAS = {'interpretacao':0,'gap-conteudo':1,'gap-linguagem':2,'atencao':3,'jurisprudencia':4,'institutos':5};
const CAD_RATINGS = [
  {r:1,l:'Errei',c:'#EF5A57'},
  {r:2,l:'Difícil',c:'#EBC55F'},
  {r:3,l:'Bom',c:'#7BC8A4'},
  {r:4,l:'Fácil',c:'#9CCBEB'}
];
const CAD_MAX_IMPORT = 200;

// ─── NÚCLEO ───
function cadLib(){return typeof FSRS!=='undefined'&&typeof FSRS.fsrs==='function';}
// Intervalo máximo = dias até a prova: nenhuma revisão fica agendada para depois dela
function cadScheduler(){
  const dx=daysToExam();
  const max=dx&&dx>0?dx:36500;
  return FSRS.fsrs(FSRS.generatorParameters({enable_short_term:false,maximum_interval:max}));
}
// Normaliza para comparar: sem acentos, sem ponto de milhar (9.784 = 9784), sem "nº" antes de número
function cadNorm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/(\d)\.(?=\d)/g,'$1').replace(/\bn[º°o.]?\s*(?=\d)/g,'').replace(/[º°ª.,;:]/g,' ').replace(/\s+/g,' ').trim();}
function cadKey(disc,norma,ref){return cadNorm(disc)+'|'+cadNorm(norma)+'|'+cadNorm(ref);}
function cadActive(){return Object.values(S.caderno).filter(i=>i&&!i.x);}
function cadDueISO(i){return localISO(new Date(i.card.due));}
function cadDue(){
  const t=todayISO();
  return cadActive().filter(i=>cadDueISO(i)<=t).sort((a,b)=>cadDueISO(a).localeCompare(cadDueISO(b))||cadErrCount(b)-cadErrCount(a));
}
function cadErrCount(i){return (i.h||[]).filter(x=>x.r===1).length;}
function cadFind(disc,norma,ref){const k=cadKey(disc,norma,ref);return cadActive().find(i=>cadKey(i.disc,i.norma,i.ref)===k)||null;}
function cadAt(iso){
  // Data de referência: meio-dia local do dia informado, ou agora quando for hoje
  if(!iso||iso===todayISO())return new Date();
  return new Date(iso+'T12:00:00');
}
function cadLabelDays(n){if(n<=0)return'hoje';if(n===1)return'amanhã';if(n<60)return'em '+n+' dias';return'em '+Math.round(n/30)+' meses';}
function cadRef(i){return i.ref?i.norma+', '+i.ref:i.norma;}
// Identifica a norma: {slug, res} (res = número da resolução da ANPD, quando for o caso)
function cadNormaId(i){
  const n=cadNorm(i.norma);
  const m=n.match(/res\S* ?cd ?\/ ?anpd (?:n )?(\d+) ?\/ ?\d{4}/);
  if(m)return{slug:CAD_RES_SLUGS[+m[1]]||'',res:+m[1]};
  const hit=CAD_SLUGS.find(([re])=>re.test(n));
  return{slug:hit?hit[1]:'',res:0};
}
function cadArt(i){return cadNorm(i.ref).match(/^art\S*\s*(\d+)(?:-([a-z]))?(?:\s+([ivxlc]+)\b)?/);}
// Link oficial; devolve '' quando não há endereço conferido
function cadOficialUrl(i){
  const id=cadNormaId(i);
  if(id.res)return CAD_ANPD_REGS;
  const path=CAD_OFICIAL[id.slug];
  if(!path)return'';
  const r=cadArt(i);
  return CAD_PLANALTO+path+(r?'#art'+r[1]+(r[2]||''):'');
}
// Link anotado (higa.me); devolve '' quando a norma não está no acervo
function cadTextoUrl(i){
  const id=cadNormaId(i);
  if(!id.slug||CAD_SEM_ANOTADO.includes(id.slug))return'';
  const r=cadArt(i);
  const anchor=r?'#art-'+r[1]+(r[2]?'-'+r[2]:'')+(r[3]?'-'+r[3]:''):'';
  return CAD_TEXTO_BASE+id.slug+anchor;
}
function cadA(u,label,title){return`<a href="${e(u)}" target="_blank" rel="noopener noreferrer" title="${e(title)}" style="color:#FFA273;font-size:12px">${label}</a>`;}
// compact = versão curta para a agenda
function cadTextoLink(i,compact){
  const of=cadOficialUrl(i),an=cadTextoUrl(i);
  const res=cadNormaId(i).res;
  const out=[];
  if(of)out.push(cadA(of,compact?(res?'ANPD':'Planalto'):(res?'Texto oficial (ANPD) ↗':'Texto oficial (Planalto) ↗'),res?'Página de regulamentações da ANPD':'Texto da norma no Planalto'));
  if(an)out.push(cadA(an,compact?'anotado':'Anotado ↗','Acervo higa.me/notas: texto oficial com âncora por dispositivo; não substitui o DOU'));
  return out.join(compact?' · ':'<span style="color:#857A70"> · </span>');
}
function cadCausaOf(v){
  const s=String(v||'').trim();
  if(!s)return'';
  if(ERR_TYPES.includes(s))return s;
  const k=cadNorm(s).replace(/ /g,'-');
  return k in CAD_CAUSAS?ERR_TYPES[CAD_CAUSAS[k]]:'';
}
function cadDiscOf(v){
  const s=cadNorm(v);
  if(!s)return'';
  const d=getDiscs().find(x=>cadNorm(x.name)===s||cadNorm(x.short)===s);
  return d?d.name:'';
}

// ─── PERSISTÊNCIA ───
function cadSave(){try{localStorage.setItem(CAD_KEY,JSON.stringify(S.caderno));}catch(_){}}
function cadLoad(){
  try{const p=JSON.parse(localStorage.getItem(CAD_KEY)||'{}');if(p&&typeof p==='object'&&!Array.isArray(p))S.caderno=p;}catch(_){}
}
function cadPut(item){
  item.u=Date.now();
  S.caderno={...S.caderno,[item.id]:item};
  cadSave();
  queueOp({op:'cadUpsert',id:item.id,v:item});
}

// ─── AÇÕES ───
// Dois tipos de registro:
//   'erro'   = item errado: conta como avaliação "Errei"; revisão no dia seguinte; no mesmo dispositivo, reincidência
//   'duvida' = item acertado com dúvida ou no chute: conta como "Difícil"; intervalo curto, sem contar como erro
function cadKindOf(k){return k==='duvida'?'duvida':'erro';}
// Devolve 'novo', 'reincidencia' (erro em dispositivo já registrado) ou 'reforco' (dúvida em dispositivo já registrado)
function cadRegister(f){
  const kind=cadKindOf(f.kind);
  const rating=kind==='duvida'?FSRS.Rating.Hard:FSRS.Rating.Again;
  const r=kind==='duvida'?2:1;
  const s=cadScheduler();
  const at=cadAt(f.date);
  const ex=cadFind(f.disc,f.norma,f.ref);
  if(ex){
    // Registro com data anterior à última avaliação do item conta como de hoje (o FSRS não volta no tempo)
    const last=ex.card&&ex.card.last_review?new Date(ex.card.last_review):null;
    const when=last&&at<last?new Date():at;
    const card=s.next(ex.card,when,rating).card;
    const nota=f.nota&&!String(ex.nota||'').includes(f.nota)?(ex.nota?ex.nota+'\n'+f.nota:f.nota):ex.nota;
    cadPut({...ex,card:JSON.parse(JSON.stringify(card)),nota:nota||'',causa:f.causa||ex.causa,h:[...(ex.h||[]),{r,d:localISO(when),o:kind}].slice(-60)});
    return kind==='duvida'?'reforco':'reincidencia';
  }
  const card=s.next(FSRS.createEmptyCard(at),at,rating).card;
  const id='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  cadPut({id,disc:f.disc,norma:f.norma,ref:f.ref||'',nota:f.nota||'',causa:f.causa||'',origem:f.origem||'manual',sid:f.sid||null,card:JSON.parse(JSON.stringify(card)),h:[{r,d:localISO(at),o:kind}],c:Date.now(),x:false});
  return'novo';
}
function cadDueDays(id){const it=S.caderno[id];return it?Math.max(0,-ageInDays(cadDueISO(it))):0;}
function cadRate(id,r){
  const it=S.caderno[id];if(!it||!cadLib())return;
  const card=cadScheduler().next(it.card,new Date(),r).card;
  cadPut({...it,card:JSON.parse(JSON.stringify(card)),h:[...(it.h||[]),{r,d:todayISO()}].slice(-60)});
  S.cadReveal='';
  flash('Próxima revisão '+cadLabelDays(cadDueDays(id)));
}
function cadDelete(id){
  const it=S.caderno[id];if(!it)return;
  if(!confirm('Excluir "'+cadRef(it)+'" do caderno?'))return;
  cadPut({...it,x:true});
  if(S.cadForm&&S.cadForm.editId===id)S.cadForm=cadEmptyForm();
  render();
}
function cadEmptyForm(){return{disc:S.form.discipline||getDiscs()[0]?.name||'',norma:'',ref:'',causa:'',nota:'',sid:null,date:'',editId:'',kind:'erro'};}
function cadSet(k,v){S.cadForm={...(S.cadForm||cadEmptyForm()),[k]:v};}
function cadSetRender(k,v){cadSet(k,v);render();}
function cadSubmit(){
  if(!cadLib()){flash('Biblioteca de revisão não carregou');return;}
  const f={...cadEmptyForm(),...(S.cadForm||{})};
  f.norma=String(f.norma||'').trim().slice(0,80);
  f.ref=String(f.ref||'').trim().slice(0,80);
  f.nota=String(f.nota||'').trim().slice(0,500);
  if(!f.disc||!f.norma){flash('Informe disciplina e norma');return;}
  if(f.editId){
    const it=S.caderno[f.editId];
    // Editar não pode transformar o item em cópia de outro dispositivo já registrado
    const dup=cadFind(f.disc,f.norma,f.ref);
    if(dup&&dup.id!==f.editId){flash('Esse dispositivo já está no caderno');return;}
    if(it)cadPut({...it,disc:f.disc,norma:f.norma,ref:f.ref,nota:f.nota,causa:f.causa});
    S.cadForm={...cadEmptyForm(),disc:f.disc};
    flash('Item atualizado');return;
  }
  const res=cadRegister({...f,origem:'manual'});
  if(S.cadLast&&f.sid&&S.cadLast.sid===f.sid)S.cadLast={...S.cadLast,added:(S.cadLast.added||0)+1};
  // Mantém disciplina, sessão, data, tipo e causa para registrar o próximo dispositivo da mesma sessão
  S.cadForm={...cadEmptyForm(),disc:f.disc,sid:f.sid,date:f.date,causa:f.causa,kind:f.kind};
  const when=cadLabelDays(cadDueDaysOfKey(f));
  flash(res==='novo'?'Dispositivo no caderno: revisão '+when:res==='reincidencia'?'Reincidência registrada: revisão '+when:'Dúvida registrada: revisão '+when);
}
function cadDueDaysOfKey(f){const it=cadFind(f.disc,f.norma,f.ref);return it?cadDueDays(it.id):1;}
function cadEdit(id){
  const it=S.caderno[id];if(!it)return;
  S.cadForm={...cadEmptyForm(),disc:it.disc,norma:it.norma,ref:it.ref,causa:it.causa,nota:it.nota,sid:it.sid,editId:id};
  S.view='caderno';render();window.scrollTo(0,0);
}
function cadCancelEdit(){S.cadForm=cadEmptyForm();render();}
// Acertos com dúvida (dc) e no chute (xc) do placar por confiança
function cadDoubtOf(x){const c=x&&x.conf;return c?(+c.dc||0)+(+c.xc||0):0;}
function cadFromSession(id,kind){
  const s=S.sessions.find(x=>x.id===id);if(!s)return;
  const k=kind?cadKindOf(kind):(wrongOf(s)>0?'erro':'duvida');
  S.cadForm={...cadEmptyForm(),disc:s.discipline,sid:s.id,date:s.date,kind:k,causa:k==='erro'&&s.errorType&&s.errorType!=='Sem erros'?s.errorType:''};
  S.view='caderno';render();window.scrollTo(0,0);
}
// Chamado por saveSession: guarda a última sessão com erros ou dúvidas para o atalho de registro
function cadAfterSession(sess){
  const w=wrongOf(sess),d=cadDoubtOf(sess);
  S.cadLast=(w>0||d>0)?{sid:sess.id,disc:sess.discipline,n:w,d,date:sess.date,added:0}:null;
}
function cadDismissLast(){S.cadLast=null;render();}
function cadReveal(id){S.cadReveal=id;render();}
function cadToggleAll(){S.cadShowAll=!S.cadShowAll;render();}
function cadClearDisc(){S.cadDisc='';S.cadReveal='';render();}
function cadOpen(){S.cadDisc='';S.cadReveal='';setView('caderno');}
// Dispositivos com revisão para hoje, por disciplina (usado pelo pomar do painel)
function cadDueByDisc(){
  if(!cadLib())return{};
  const out={};
  cadDue().forEach(i=>{out[i.disc]=(out[i.disc]||0)+1;});
  return out;
}

// ─── IMPORTAÇÃO (JSON gerado pelas skills) ───
// Formato: {"tipo":"caderno-de-erros","versao":1,"itens":[{"disciplina":"LGPD","norma":"LGPD (Lei 13.709/2018)",
//   "dispositivo":"art. 7º, IX","causa":"institutos","nota":"pista curta","data":"2026-12-02"}]}
// Campo opcional por item: "tipo":"duvida" para acerto com dúvida ou chute (padrão: erro).
// Também aceita a lista de itens sozinha. O texto colado é tratado só como dado: JSON.parse, validação
// campo a campo e escape na exibição. Nada do conteúdo é executado.
function cadParseImport(txt){
  const s=String(txt||'');
  const i=s.search(/[\[{]/);
  const j=Math.max(s.lastIndexOf('}'),s.lastIndexOf(']'));
  if(i<0||j<i)throw new Error('não encontrei um JSON no texto colado');
  const p=JSON.parse(s.slice(i,j+1));
  const items=Array.isArray(p)?p:(p&&Array.isArray(p.itens)?p.itens:null);
  if(!items)throw new Error('o JSON precisa ter a lista "itens"');
  if(items.length>CAD_MAX_IMPORT)throw new Error('no máximo '+CAD_MAX_IMPORT+' itens por importação');
  return items;
}
function cadImport(){
  if(!cadLib()){flash('Biblioteca de revisão não carregou');return;}
  const el=document.getElementById('cad-import');
  const txt=el?el.value:'';
  let items;
  try{items=cadParseImport(txt);}catch(err){S.cadMsg='Erro: '+err.message;render();return;}
  const today=todayISO();
  let novos=0,reinc=0,duv=0;const rej=[];
  items.forEach((x,n)=>{
    if(!x||typeof x!=='object'){rej.push('item '+(n+1)+': formato inválido');return;}
    const disc=cadDiscOf(x.disciplina);
    const norma=String(x.norma||'').trim().slice(0,80);
    if(!disc){rej.push('item '+(n+1)+': disciplina "'+String(x.disciplina||'').slice(0,40)+'" não existe no app');return;}
    if(!norma){rej.push('item '+(n+1)+': sem norma');return;}
    const d=/^\d{4}-\d{2}-\d{2}$/.test(String(x.data||''))&&x.data<=today?x.data:today;
    const res=cadRegister({disc,norma,ref:String(x.dispositivo||x.ref||'').trim().slice(0,80),nota:String(x.nota||'').trim().slice(0,500),causa:cadCausaOf(x.causa),date:d,kind:cadKindOf(x.tipo),origem:String(x.origem||'importação').slice(0,40)});
    if(res==='novo')novos++;else if(res==='reincidencia')reinc++;else duv++;
  });
  S.cadMsg=`Importação: ${novos} ${novos===1?'item novo':'itens novos'}, ${reinc} ${reinc===1?'reincidência':'reincidências'}`+(duv?`, ${duv} ${duv===1?'dúvida em item existente':'dúvidas em itens existentes'}`:'')+(rej.length?`, ${rej.length} ${rej.length===1?'rejeitado':'rejeitados'} (${rej.slice(0,5).join('; ')}${rej.length>5?'; ...':''})`:'')+'.';
  if(el)el.value='';
  render();
}

// ─── SUPABASE ───
function cadToDB(i){return{id:i.id,discipline:i.disc,norma:i.norma,ref:i.ref||'',nota:i.nota||'',causa:i.causa||'',origem:i.origem||'',session_id:i.sid||null,card:i.card,due:cadDueISO(i),hist:i.h||[],created_ms:i.c||0,updated_ms:i.u||0,deleted:!!i.x};}
function cadFromDB(r){return{id:r.id,disc:r.discipline,norma:r.norma,ref:r.ref||'',nota:r.nota||'',causa:r.causa||'',origem:r.origem||'',sid:r.session_id==null?null:+r.session_id,card:r.card,h:Array.isArray(r.hist)?r.hist:[],c:+r.created_ms||0,u:+r.updated_ms||0,x:!!r.deleted};}
async function cadPush(op){
  try{await sbReq('review_items',{method:'POST',headers:{'Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(cadToDB(op.v))});}
  catch(err){if(trailMissingTable(err))S.cadCloud='missing';else throw err;}
}
async function cadPull(){
  try{
    const r=await sbReq('review_items?select=*');
    const rows=await r.json();
    S.cadCloud='ok';
    const merged={...S.caderno};
    const remote=new Map(rows.map(x=>[x.id,cadFromDB(x)]));
    remote.forEach((v,id)=>{const l=merged[id];if(!l||(l.u||0)<v.u)merged[id]=v;});
    const toPush=[];
    Object.entries(merged).forEach(([id,v])=>{const rv=remote.get(id);if(!rv||(rv.u||0)<(v.u||0))toPush.push({op:'cadUpsert',id,v});});
    S.caderno=merged;cadSave();
    if(toPush.length){const known=new Set(S.pending.filter(p=>p.op==='cadUpsert').map(p=>p.id));toPush.forEach(p=>{if(!known.has(p.id))S.pending.push(p);});savePending();flushPending();}
  }catch(err){
    S.cadCloud=trailMissingTable(err)?'missing':'error';
  }
}

// ─── VIEW ───
function cadStats(){
  const act=cadActive();const t=todayISO();const due=cadDue();
  const since=daysAgoISO(30);
  // Só revisões feitas no caderno; registros vindos de questões (erro ou dúvida) ficam fora da retenção
  const revs=act.flatMap(i=>(i.h||[]).filter(x=>!x.o&&x.d>=since));
  const ok=revs.filter(x=>x.r>1).length;
  return{total:act.length,due:due.length,late:due.filter(i=>cadDueISO(i)<t).length,revs:revs.length,ret:revs.length?Math.round(ok/revs.length*100):null,reinc:act.filter(i=>cadErrCount(i)>=2).length};
}
function cadPlural(n,um,varios){return n+' '+(n===1?um:varios);}
function cadLastBanner(){
  const L=S.cadLast;if(!L)return'';
  const partes=[];
  if(L.n)partes.push(cadPlural(L.n,'item errado','itens errados'));
  if(L.d)partes.push(cadPlural(L.d,'acerto com dúvida ou chute','acertos com dúvida ou chute'));
  const btn=(kind,label)=>`<button onclick="cadFromSession(${+L.sid},'${kind}')" style="padding:8px 14px;border-radius:8px;border:1px solid #FF7A3D;background:transparent;color:#FF7A3D;font-size:12px">${label}</button>`;
  return`<div style="${card('margin-bottom:16px;border-color:rgba(255,122,61,.45)')}">
    <div style="font-size:13px;color:#F3EDE7;line-height:1.5">Última sessão em ${e(L.disc)}: ${partes.join(' e ')}${L.added?` · ${cadPlural(L.added,'dispositivo registrado','dispositivos registrados')}`:''}.</div>
    <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
      ${L.n?btn('erro','Registrar os erros'):''}
      ${L.d?btn('duvida','Registrar as dúvidas'):''}
      <button onclick="cadDismissLast()" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(243,237,231,.12);background:transparent;color:#B3A79C;font-size:12px">Agora não</button>
    </div>
  </div>`;
}
function cadHistLabel(i){
  const errs=cadErrCount(i);
  const duv=(i.h||[]).filter(x=>x.o==='duvida').length;
  const out=[];
  if(errs)out.push(cadPlural(errs,'erro','erros'));
  if(duv)out.push(cadPlural(duv,'dúvida','dúvidas'));
  return out.join(' e ')||'sem erros registrados';
}
function cadReviewCard(it){
  const dm=discMeta(it.disc);
  const shown=S.cadReveal===it.id;
  let prev={};
  try{const rep=cadScheduler().repeat(it.card,new Date());CAD_RATINGS.forEach(x=>{prev[x.r]=rep[x.r].card.scheduled_days;});}catch(_){}
  const btns=CAD_RATINGS.map(x=>`<button onclick="cadRate('${jsq(it.id)}',${x.r})" style="flex:1;min-width:70px;padding:10px 6px;border-radius:8px;border:1px solid ${x.c}88;background:transparent;color:${x.c};font-size:13px;font-weight:600">${x.l}<span style="display:block;font-size:11px;font-weight:400;color:#B3A79C;margin-top:3px">${prev[x.r]!=null?cadLabelDays(prev[x.r]):''}</span></button>`).join('');
  return`<div style="border:1px solid #2B251F;border-left:3px solid ${dm.color};border-radius:10px;padding:16px;background:#1F1A16">
    <div style="font-size:11px;color:#B3A79C;letter-spacing:.04em">${e(it.disc)}${cadDueISO(it)<todayISO()?' · <span style="color:#EF5A57">atrasado desde '+fmtShort(cadDueISO(it))+'</span>':''}</div>
    <div style="font-size:20px;font-weight:600;color:#F3EDE7;margin-top:6px;line-height:1.3">${e(cadRef(it))}</div>
    <div style="font-size:12px;color:#B3A79C;margin-top:6px">${cadHistLabel(it)}${it.causa?' · '+e(it.causa):''}</div>
    <div style="font-size:12px;color:#DDD3C9;margin-top:12px;line-height:1.55">Antes de abrir a pista: o que o dispositivo diz e em que ponto a banca pode trocar uma palavra?</div>
    ${it.nota?(shown?`<div style="margin-top:10px;padding:12px;border-radius:8px;background:#120F0D;border:1px solid rgba(243,237,231,.08);font-size:13px;color:#F3EDE7;line-height:1.55;white-space:pre-wrap">${e(it.nota)}</div>`:`<button onclick="cadReveal('${jsq(it.id)}')" style="margin-top:10px;padding:8px 14px;border-radius:8px;border:1px solid rgba(243,237,231,.12);background:transparent;color:#FFA273;font-size:12px">Mostrar pista</button>`):''}
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">${btns}</div>
    <div style="display:flex;gap:14px;margin-top:10px;align-items:center;flex-wrap:wrap">
      ${cadTextoLink(it)}
      <button class="edit-btn" onclick="cadEdit('${jsq(it.id)}')">✎ editar</button>
      <button class="edit-btn" onclick="cadDelete('${jsq(it.id)}')">✕ excluir</button>
    </div>
  </div>`;
}
function cadFormHtml(){
  const f=S.cadForm||cadEmptyForm();
  const inp='width:100%;padding:10px 12px;font-size:13px';
  const discOpts=getDiscs().map(d=>`<option value="${e(d.name)}" ${d.name===f.disc?'selected':''}>${e(d.name)}</option>`).join('');
  const causaOpts=['',...ERR_TYPES].map(t=>`<option value="${e(t)}" ${t===f.causa?'selected':''}>${t?e(t):'Causa (opcional)'}</option>`).join('');
  const sess=f.sid?S.sessions.find(x=>x.id===f.sid):null;
  const kind=cadKindOf(f.kind);
  const kbtn=(k,label)=>`<button onclick="cadSetRender('kind','${k}')" aria-pressed="${kind===k}" style="padding:7px 12px;border-radius:8px;${navStyle(kind===k)};font-size:12px">${label}</button>`;
  const ajuda=f.editId?'A agenda de revisão não muda ao editar.':kind==='duvida'?'Acerto com dúvida ou no chute: entra com intervalo curto e não conta como erro.':'Um registro por dispositivo. Se ele já estiver no caderno, conta como reincidência e a revisão volta para amanhã.';
  return`<div style="${card('margin-bottom:18px')}">
    <h2 style="font-weight:600;font-size:16px;color:#F3EDE7;margin-bottom:4px">${f.editId?'Editar item':kind==='duvida'?'Registrar acerto com dúvida':'Registrar dispositivo errado'}</h2>
    ${f.editId?'':`<div style="display:flex;gap:6px;margin:8px 0 10px;flex-wrap:wrap">${kbtn('erro','Errei a questão')}${kbtn('duvida','Acertei com dúvida ou chute')}</div>`}
    <div style="font-size:12px;color:#B3A79C;margin-bottom:14px">${sess?`Vinculado à sessão de ${fmtShort(sess.date)} (${e(sess.discipline)}). `:''}${ajuda}</div>
    <div class="grid-form" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div>${lbl('Disciplina',true)}<select onchange="cadSetRender('disc',this.value)" style="${inp}">${discOpts}</select></div>
      <div>${lbl('Norma',true)}<input list="cad-normas" value="${e(f.norma)}" oninput="cadSet('norma',this.value)" placeholder="LGPD (Lei 13.709/2018)" style="${inp}"><datalist id="cad-normas">${CAD_NORMAS.map(n=>`<option value="${e(n)}">`).join('')}</datalist></div>
      <div>${lbl('Dispositivo')}<input value="${e(f.ref)}" oninput="cadSet('ref',this.value)" placeholder="art. 7º, IX" style="${inp}"></div>
      <div>${lbl(kind==='duvida'?'Motivo da dúvida':'Causa')}<select onchange="cadSet('causa',this.value)" style="${inp}">${causaOpts}</select></div>
    </div>
    <div style="margin-top:12px">${lbl('Pista')}<textarea oninput="cadSet('nota',this.value)" rows="3" placeholder="A troca que a banca fez e a redação correta, em uma ou duas linhas" style="${inp}">${e(f.nota)}</textarea></div>
    <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
      <button onclick="cadSubmit()" style="padding:10px 18px;border-radius:8px;border:none;background:#FF7A3D;color:#120F0D;font-weight:600;font-size:13px">${f.editId?'Salvar alterações':'Adicionar ao caderno'}</button>
      ${f.editId||f.sid?`<button onclick="cadCancelEdit()" style="padding:10px 18px;border-radius:8px;border:1px solid rgba(243,237,231,.12);background:transparent;color:#B3A79C;font-size:13px">${f.editId?'Cancelar':'Desvincular da sessão'}</button>`:''}
    </div>
  </div>`;
}
function buildCaderno(){
  if(!cadLib())return`<div class="view-content"><div style="${card()}">A biblioteca de revisão (vendor/ts-fsrs.umd.js) não carregou. Recarregue a página com internet.</div></div>`;
  const st=cadStats();
  const allDue=cadDue();
  const due=S.cadDisc?allDue.filter(i=>i.disc===S.cadDisc):allDue;
  const metric=(l,v,sub,color)=>`<div style="background:#1B1714;border:1px solid #2B251F;border-radius:12px;padding:16px;min-width:0">
      <div style="font-size:12px;color:#B3A79C">${l}</div>
      <div style="font-size:30px;font-weight:600;color:${color||'#F3EDE7'};margin-top:6px;line-height:1.1">${v}</div>
      <div style="font-size:12px;color:#B3A79C;margin-top:6px">${sub}</div></div>`;
  let h=`<div class="view-content">
  <div style="margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid rgba(243,237,231,.08)">
    <h1 style="font-weight:700;font-size:24px;color:#F3EDE7">Caderno de erros</h1>
    <div style="font-size:12px;color:#B3A79C;margin-top:4px">Revisão por dispositivo com agenda FSRS. O intervalo máximo acompanha os dias até a prova.</div>
  </div>
  ${S.sbUrl&&S.cadCloud==='missing'?`<div style="${card('margin-bottom:16px;border-color:rgba(235,197,95,.4)')}"><div style="font-size:13px;color:#EBC55F;margin-bottom:8px">O caderno está salvo só neste aparelho. Para sincronizar com a nuvem, rode este SQL uma vez no SQL Editor do Supabase e recarregue a página:</div><div style="background:#120F0D;border:1px solid rgba(243,237,231,.08);padding:12px;font-size:11px;color:#B3A79C;white-space:pre;overflow-x:auto">${e(CAD_SQL)}</div></div>`:''}
  ${cadLastBanner()}
  <div class="grid-metrics" style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px">
    ${metric('Para hoje',st.due,st.late?`${st.late} ${st.late===1?'atrasado':'atrasados'}`:'em dia',st.due?'#FF7A3D':'#7BC8A4')}
    ${metric('No caderno',st.total,'dispositivos ativos')}
    ${metric('Retenção 30 dias',st.ret==null?'sem dados':st.ret+'%',st.revs?`${st.revs} ${st.revs===1?'revisão':'revisões'} no período`:'nenhuma revisão ainda')}
    ${metric('Reincidentes',st.reinc,'dispositivos com 2 erros ou mais',st.reinc?'#EF5A57':'#F3EDE7')}
  </div>`;
  if(S.cadMsg)h+=`<div style="${card('margin-bottom:16px')}"><div style="font-size:13px;color:#F3EDE7;line-height:1.5">${e(S.cadMsg)}</div></div>`;
  h+=`<div style="${card('margin-bottom:18px')}">
    <h2 style="font-weight:600;font-size:16px;color:#F3EDE7;margin-bottom:12px">Revisar agora${due.length>1?` <span style="font-size:12px;color:#B3A79C;font-weight:400">· mais ${due.length-1} na fila</span>`:''}</h2>
    ${S.cadDisc?`<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;font-size:12px;color:#B3A79C">Só ${e(S.cadDisc)}<button onclick="cadClearDisc()" style="background:transparent;border:none;color:#FF7A3D;font-size:12px;padding:0">ver todas as disciplinas${allDue.length>due.length?' ('+(allDue.length-due.length)+' na fila)':''}</button></div>`:''}
    ${due.length?cadReviewCard(due[0]):`<div style="font-size:13px;color:#7BC8A4;padding:6px 0">${S.cadDisc?'Disciplina em dia: a árvore foi regada.':'Nada para revisar hoje.'}</div>`}
  </div>`;
  h+=cadFormHtml();
  // Dispositivos que mais derrubam
  const top=cadActive().filter(i=>cadErrCount(i)>=1).sort((a,b)=>cadErrCount(b)-cadErrCount(a)||cadDueISO(a).localeCompare(cadDueISO(b))).slice(0,8);
  if(top.length)h+=`<div style="${card('margin-bottom:18px')}">
    <h2 style="font-weight:600;font-size:16px;color:#F3EDE7;margin-bottom:10px">Dispositivos com mais erros</h2>
    ${top.map(i=>`<div style="display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid rgba(243,237,231,.08);font-size:13px"><span style="color:#F3EDE7;min-width:0">${e(cadRef(i))} <span style="color:#B3A79C;font-size:11px">· ${e(discMeta(i.disc).short)}</span></span><span style="color:${cadErrCount(i)>=2?'#EF5A57':'#B3A79C'};white-space:nowrap">${cadPlural(cadErrCount(i),'erro','erros')} · revisão ${cadLabelDays(-ageInDays(cadDueISO(i)))}</span></div>`).join('')}
  </div>`;
  // Importação
  h+=`<details style="${card('margin-bottom:18px')}" ${S.cadMsg&&S.cadMsg.startsWith('Erro')?'open':''}>
    <summary style="cursor:pointer;font-weight:600;font-size:15px;color:#F3EDE7">Importar do Claude (JSON)</summary>
    <div style="font-size:12px;color:#B3A79C;line-height:1.6;margin:10px 0">Cole o bloco JSON gerado pelas skills de estudo. Disciplina precisa existir no app (nome ou sigla). Causa aceita o rótulo completo ou os códigos ${Object.keys(CAD_CAUSAS).join(', ')}. Para acerto com dúvida ou chute, inclua "tipo":"duvida" no item. Até ${CAD_MAX_IMPORT} itens por vez.</div>
    <textarea id="cad-import" rows="6" placeholder='{"tipo":"caderno-de-erros","versao":1,"itens":[{"disciplina":"LGPD","norma":"LGPD (Lei 13.709/2018)","dispositivo":"art. 7º, IX","causa":"institutos","nota":"Legítimo interesse não se aplica a dado sensível"}]}' style="width:100%;padding:12px;font-size:12px"></textarea>
    <button onclick="cadImport()" style="margin-top:10px;padding:10px 18px;border-radius:8px;border:1px solid #FF7A3D;background:transparent;color:#FF7A3D;font-size:13px">Importar</button>
  </details>`;
  // Lista completa
  const all=cadActive().sort((a,b)=>cadDueISO(a).localeCompare(cadDueISO(b)));
  if(all.length){
    const list=S.cadShowAll?all:all.slice(0,10);
    h+=`<div style="${card()}">
      <h2 style="font-weight:600;font-size:16px;color:#F3EDE7;margin-bottom:10px">Agenda</h2>
      ${list.map(i=>`<div class="tt-row" style="display:flex;gap:12px;align-items:center;padding:10px 4px;border-bottom:1px solid rgba(243,237,231,.08);border-left:3px solid ${discMeta(i.disc).color};padding-left:10px">
        <div style="flex:1;min-width:0"><div style="font-size:13px;color:#F3EDE7">${e(cadRef(i))}</div>${cadTextoLink(i,true)?`<div style="margin-top:2px">${cadTextoLink(i,true)}</div>`:''}<div style="font-size:11px;color:#B3A79C;margin-top:2px">${e(i.disc)} · ${cadHistLabel(i)}</div></div>
        <div style="font-size:12px;color:${cadDueISO(i)<=todayISO()?'#FF7A3D':'#B3A79C'};white-space:nowrap">${cadDueISO(i)<=todayISO()?'hoje':fmtShort(cadDueISO(i))}</div>
        <button class="edit-btn" onclick="cadEdit('${jsq(i.id)}')" title="Editar">✎</button>
        <button class="del-btn" onclick="cadDelete('${jsq(i.id)}')" title="Excluir">✕</button>
      </div>`).join('')}
      ${all.length>10?`<button onclick="cadToggleAll()" style="margin-top:10px;background:transparent;border:none;color:#FF7A3D;font-size:13px;padding:0">${S.cadShowAll?'Mostrar menos':'Mostrar todos os '+all.length}</button>`:''}
    </div>`;
  }
  h+=`</div>`;
  return h;
}
function buildCadernoDashCard(){
  if(!cadLib())return'';
  const st=cadStats();
  if(!st.total&&!S.cadLast)return'';
  return`<div style="${card('margin-bottom:18px')}">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
      <h2 style="font-weight:600;font-size:16px;color:#F3EDE7">Caderno de erros</h2>
      <button onclick="cadOpen()" style="background:transparent;border:none;color:#FF7A3D;font-size:13px;padding:0">${st.due?'Revisar agora':'Abrir o caderno'}</button>
    </div>
    <div style="font-size:12px;color:#DDD3C9;margin-top:6px">${st.due?`${cadPlural(st.due,'dispositivo','dispositivos')} para hoje`:'Nada para revisar hoje'}${st.late?` · <span style="color:#EF5A57">${cadPlural(st.late,'atrasado','atrasados')}</span>`:''} · ${st.total} no caderno${st.ret!=null?` · retenção de ${st.ret}% em 30 dias`:''}</div>
    ${S.cadLast?`<button onclick="cadOpen()" style="margin-top:10px;padding:6px 12px;border-radius:8px;border:1px solid rgba(255,122,61,.5);background:transparent;color:#FFA273;font-size:12px">Registrar a última sessão no caderno</button>`:''}
  </div>`;
}
