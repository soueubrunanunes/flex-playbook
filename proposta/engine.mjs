/**
 * Motor de propostas Vivo Empresas, extraído da versão publicada 30.
 * Código de origem: 5c31392c2611330727ee8481cef19b04d1b0b482.
 * Ponto de entrada: gerarPropostas(entrada, ofertas, opcoes).
 * A integração HTTP opcional usa criarRotaPropostas(configuracao).
 */

export const money = cents => new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(cents/100);
export const integer = (v,min,max,label) => {
  const n=Number(v);
  if(!['number','string'].includes(typeof v) || String(v).trim()==='' || !Number.isSafeInteger(n) || n<min || n>max) throw new Error(`${label}: informe um número inteiro de ${min} a ${max}.`);
  return n;
};
export function parseMoney(value) {
  let s=String(value).trim().replace(/^R\$\s*/, '').replace(/\s/g,'');
  if(s.includes(',')) {
    if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(s)) throw new Error('Informe um valor válido, com até duas casas decimais.');
    s=s.replace(/\./g,'').replace(',','.');
  }
  if(!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Informe um valor válido, com até duas casas decimais.');
  const [whole,decimal='']=s.split('.');
  const cents=Number(whole)*100+Number(decimal.padEnd(2,'0'));
  if(!Number.isSafeInteger(cents)||cents<0||cents>100000000) throw new Error('Valor fora do limite permitido.');
  return cents;
}
export const tariffTable=p=>p.table||'totalization';
export const confirmedRates=(c,table,type)=>c[type].filter(p=>p.confirmed&&tariffTable(p)===table);
export function fiberError(c,s){
  const available=confirmedRates(c,s.table||'totalization','fiber');
  return `Falta uma tarifa de fibra confirmada para ${s.speed} Mbps nesta tabela.${available.length?' Velocidades confirmadas: '+[...new Set(available.map(p=>p.speed))].join(', ')+' Mbps.':' Confirme a fibra em Condições comerciais.'}`;
}
export function validateCatalog(c) {
  if(!c||c.version!==1||!Array.isArray(c.mobile)||!Array.isArray(c.fiber)) throw new Error('Tabela inválida.');
  if(c.mobile.length>24||c.fiber.length>24) throw new Error('Cadastre até 24 tarifas em cada categoria.');
  const ids=new Set();
  for(const p of [...c.mobile,...c.fiber]){
    if(typeof p.id!=='string'||!p.id||ids.has(p.id)) throw new Error('Identificador de tarifa inválido ou repetido.');
    ids.add(p.id);
    integer(p.cents,0,100000000,'Preço');
    if(p.table&&!['standalone','totalization'].includes(p.table))throw new Error('Tabela comercial inválida.');
    if(typeof p.confirmed!=='boolean'||typeof p.name!=='string'||typeof p.source!=='string') throw new Error('Dados da tarifa inválidos.');
  }
  for(const p of c.mobile) integer(p.gb,1,1000,'GB do plano');
  for(const p of c.fiber) integer(p.speed,1,10000,'Velocidade');
  for(const key of ['convergence','portability','debit']){
    const b=c.bonuses?.[key];
    if(!b||typeof b.confirmed!=='boolean') throw new Error('Bônus inválido.');
    integer(b.gb,0,1000,'Bônus');
  }
  return c;
}
export function validateScenario(s) {
  if(s.table&&!['standalone','totalization'].includes(s.table))throw new Error('Selecione uma tabela comercial válida.');
  integer(s.lines,1,20,'Quantidade de linhas');
  integer(s.target,0,20000,'Franquia desejada');
  integer(s.speed,0,10000,'Velocidade da fibra');
  integer(s.budget,0,100000000,'Teto mensal');
  integer(s.portLines,0,s.lines,'Linhas com portabilidade');
  if(!s.eligible) throw new Error('Confirme a elegibilidade e a combinação das tarifas para este atendimento.');
  return s;
}
export function bonusTotal(c,s) {
  const b=c.bonuses;
  if(s.convergence && !s.speed) throw new Error('O bônus de convergência requer fibra nesta simulação.');
  const rules=[['convergence',s.convergence],['debit',s.debit],['portability',s.portLines>0]];
  for(const [key,on] of rules) if(on&&!b[key].confirmed) throw new Error('Confirme a regra do bônus selecionado em Condições comerciais.');
  const convergence=s.convergence?b.convergence.gb:0;
  const portability=s.portLines*b.portability.gb;
  const debit=s.debit?b.debit.gb:0;
  return {convergence,portability,debit,total:convergence+portability+debit};
}
export function calculate(c,s,counts,fiberId) {
  validateCatalog(c);validateScenario(s);
  if(!counts||typeof counts!=='object'||Array.isArray(counts)) throw new Error('Composição inválida.');
  let lines=0,baseGB=0,mobileCents=0;
  const breakdown=[];
  for(const [id,qty] of Object.entries(counts)) {
    integer(qty,0,20,'Quantidade');
    if(!qty) continue;
    const p=c.mobile.find(p=>p.id===id&&p.confirmed&&tariffTable(p)===(s.table||'totalization'));
    if(!p) throw new Error('A composição contém uma tarifa móvel não confirmada.');
    lines+=qty;baseGB+=qty*p.gb;mobileCents+=qty*p.cents;
    breakdown.push({...p,qty,subtotal:qty*p.cents});
  }
  if(lines!==s.lines) throw new Error(`A composição precisa ter exatamente ${s.lines} linhas; foram informadas ${lines}.`);
  const fiber=s.speed?c.fiber.find(p=>p.id===fiberId&&p.confirmed&&p.speed===s.speed&&tariffTable(p)===(s.table||'totalization')):null;
  if(s.speed&&!fiber) throw new Error(fiberError(c,s));
  const bonus=bonusTotal(c,s),cents=mobileCents+(fiber?.cents||0),totalGB=baseGB+bonus.total;
  return {counts:{...counts},lines,baseGB,totalGB,mobileCents,fiber,bonus,cents,breakdown,withinBudget:cents<=s.budget,meetsTarget:totalGB>=s.target,speed:s.speed};
}
const cmp=(a,b)=>a.cost-b.cost||a.gb-b.gb||a.key.localeCompare(b.key);
// Exact unbounded-knapsack DP. For each (line count, base GB), keep the three
// cheapest distinct multisets. Adding the same future plans preserves their order.
export function simulate(c,s) {
  validateCatalog(c);validateScenario(s);
  const bonus=bonusTotal(c,s),plans=confirmedRates(c,s.table||'totalization','mobile');
  if(!plans.length) throw new Error('Confirme pelo menos uma tarifa móvel em Condições comerciais.');
  const fibers=s.speed?confirmedRates(c,s.table||'totalization','fiber').filter(p=>p.speed===s.speed):[null];
  if(!fibers.length) throw new Error(fiberError(c,s));
  if(Math.max(...plans.map(p=>p.gb))*s.lines+bonus.total<s.target) return [];
  const needed=Math.max(0,s.target-bonus.total),maxGB=Math.max(...plans.map(p=>p.gb));
  const dp=Array.from({length:s.lines+1},()=>new Map());
  dp[0].set(0,[{cost:0,gb:0,counts:{},key:''}]);
  for(const p of plans){
    for(let n=1;n<=s.lines;n++){
      for(const variants of dp[n-1].values()){
        for(const v of variants){
          const nextGB=v.gb+p.gb;
          if(nextGB+(s.lines-n)*maxGB<needed)continue;
          const bucket=Math.min(needed,nextGB);
          const counts={...v.counts,[p.id]:(v.counts[p.id]||0)+1};
          const key=Object.keys(counts).sort().map(k=>`${k}:${counts[k]}`).join('|');
          const candidate={cost:v.cost+p.cents,gb:nextGB,counts,key};
          const old=dp[n].get(bucket)||[];
          if(!old.some(x=>x.key===key)) dp[n].set(bucket,[...old,candidate].sort(cmp).slice(0,3));
        }
      }
    }
  }
  const choices=[];
  for(const variants of dp[s.lines].values()){
    for(const v of variants) if(v.gb+bonus.total>=s.target) for(const f of fibers) choices.push({counts:v.counts,fiberId:f?.id,cost:v.cost+(f?.cents||0),gb:v.gb,key:v.key+'|'+(f?.id||'')});
  }
  choices.sort((a,b)=>a.cost-b.cost||(a.gb-b.gb)||a.key.localeCompare(b.key));
  return choices.slice(0,3).map(v=>calculate(c,s,v.counts,v.fiberId));
}



// Enumerate multisets rather than line permutations. Retain the highest GB at
// each monthly cost, then the efficient cost/GB frontier for this tariff family.
// Unlike the cheapest-three allocator, this also finds richer plans near a cap.
export function allocateWithinBudget(c,s){
  const plans=c.mobile.filter(p=>p.confirmed),fiber=s.speed?c.fiber.find(f=>f.speed===s.speed&&f.confirmed):null;
  if(!plans.length||s.speed&&!fiber)return [];
  const limit=s.budget-(fiber?.cents||0),bonus=bonusTotal(c,s),byCost=new Map(),counts=new Array(plans.length).fill(0);
  const keyIndex=plans.findIndex(p=>p.id===s.keyPlanId);
  const planPortRules=plans.some(p=>p.portabilityOnly||p.portabilityBonusGB!=null);
  const cheapest=plans.map((_,i)=>Math.min(...plans.slice(i).map(p=>p.cents)));
  const biggest=plans.map((_,i)=>Math.max(...plans.slice(i).map(p=>p.gb)));
  function walk(i,left,cost,gb){
    if(cost+left*cheapest[i]>limit||gb+left*biggest[i]+bonus.total<s.target)return;
    const p=plans[i];
    if(i===plans.length-1){
      const totalCost=cost+left*p.cents,totalGB=gb+left*p.gb;
      if(totalCost>limit||totalGB+bonus.total<s.target)return;
      counts[i]=left;
      const portOnly=planPortRules?plans.reduce((n,p,j)=>n+(p.portabilityOnly?counts[j]:0),0):0;
      if(portOnly>s.portLines)return;
      const portBonusLines=planPortRules?Math.min(Math.max(0,s.portLines-portOnly),plans.reduce((n,p,j)=>n+(p.portabilityBonusGB?counts[j]:0),0)):s.portLines;
      const effectiveGB=totalGB+(planPortRules?portBonusLines*c.bonuses.portability.gb:0);
      const actualTotal=totalGB+bonus.total-(planPortRules?(s.portLines-portBonusLines)*c.bonuses.portability.gb:0);
      if(actualTotal<s.target)return;
      const previous=byCost.get(totalCost);
      if(!previous||effectiveGB>previous.gb||effectiveGB===previous.gb&&keyIndex>=0&&counts[keyIndex]>previous.counts[keyIndex])byCost.set(totalCost,{gb:effectiveGB,counts:counts.slice(),portBonusLines});
      return;
    }
    for(let n=0;n<=left;n++){counts[i]=n;walk(i+1,left-n,cost+n*p.cents,gb+n*p.gb);}
  }
  walk(0,s.lines,0,0);
  let maxGB=-1;
  return [...byCost.entries()].sort((a,b)=>a[0]-b[0]).filter(([,v])=>{if(s.preserveCosts)return true;if(v.gb<=maxGB)return false;maxGB=v.gb;return true;}).map(([,v])=>calculate(c,planPortRules?{...s,portLines:v.portBonusLines}:s,Object.fromEntries(plans.map((p,i)=>[p.id,v.counts[i]]).filter(([,qty])=>qty)),fiber?.id));
}

const normalized=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const features=r=>new Set((r.includes||[]).map(normalized));
const payment=r=>/anual/i.test(r.unitsNote||'')?'annual':'monthly';
function benefitOrder(a,b){return (b.totalGB||0)-(a.totalGB||0)||(b.speedMbps||0)-(a.speedMbps||0)||features(b).size-features(a).size||(b.keyOffer?.quantity||0)-(a.keyOffer?.quantity||0)||String(a.id).localeCompare(String(b.id));}
function valueOrder(a,b){
  const gainA=a.lines?a.totalGB:a.speedMbps,gainB=b.lines?b.totalGB:b.speedMbps;
  return gainB*a.monthlyCents-gainA*b.monthlyCents||a.monthlyCents-b.monthlyCents||benefitOrder(a,b);
}
function opportunityOrder(a,b){
  const coverageA=(a.keyOffer?.quantity||0)/(a.lines||1),coverageB=(b.keyOffer?.quantity||0)/(b.lines||1);
  return coverageB-coverageA||valueOrder(a,b);
}
function dominates(a,b){
  if(a.monthlyCents>b.monthlyCents||a.lines!==b.lines||a.tv!==b.tv||!!a.voice!==!!b.voice||payment(a)!==payment(b)||a.termMonths!==b.termMonths||(a.setupCents||0)>(b.setupCents||0))return false;
  if(a.totalGB<b.totalGB||a.speedMbps<b.speedMbps)return false;
  const fa=features(a),fb=features(b);if(![...fb].every(f=>fa.has(f)))return false;
  return a.monthlyCents<b.monthlyCents||a.totalGB>b.totalGB||a.speedMbps>b.speedMbps||fa.size>fb.size||(a.setupCents||0)<(b.setupCents||0);
}
// Remove same-price offers that give less data/speed without compensating
// services or better contract/payment conditions. Never trade GB for speed.
export function preferSamePriceAdvantages(results){
  const groups=new Map();
  for(const r of results){const group=groups.get(r.monthlyCents)||[];group.push(r);groups.set(r.monthlyCents,group);}
  return results.filter(r=>!groups.get(r.monthlyCents).some(o=>o!==r&&dominates(o,r)));
}
// A close price means at most R$5 or 3% of the starting offer, whichever is
// greater. Compare against that original offer, so a chain cannot inflate it.
// Never exchange data, speed, services, payment terms or setup fees for a gain.
export function nearbyAdvantage(base,results,cap=Infinity){
  const tolerance=Math.max(500,Math.round(base.monthlyCents*0.03));
  const better=results.filter(r=>r.monthlyCents>=base.monthlyCents&&r.monthlyCents<=Math.min(cap,base.monthlyCents+tolerance)&&dominates({...r,monthlyCents:base.monthlyCents},base));
  const next=better.sort(benefitOrder)[0];
  return next?{...next,advantageFromCents:base.monthlyCents}:base;
}
export function selectBudgetTiers(results,budgetCents){
  const seen=new Set();
  const eligible=preferSamePriceAdvantages(results).filter(r=>Number.isSafeInteger(r.monthlyCents)&&r.monthlyCents>=0&&r.monthlyCents<=budgetCents).sort((a,b)=>a.monthlyCents-b.monthlyCents||benefitOrder(a,b)).filter(r=>{
    const key=[r.monthlyCents,r.lines,r.totalGB,r.speedMbps,r.tv,r.voice,payment(r),r.termMonths,r.setupCents||0,[...features(r)].sort().join('|')].join(':');
    if(seen.has(key))return false;seen.add(key);return true;
  });
  const efficient=[];
  for(const r of eligible)if(!eligible.some(o=>o!==r&&dominates(o,r)))efficient.push(r);
  const byPrice=new Map();for(const r of efficient)if(!byPrice.has(r.monthlyCents))byPrice.set(r.monthlyCents,r);
  const options=[...byPrice.values()];
  if(!options.length)return [];
  if(options.length===1)return [{...options[0],budgetTier:'only',currentMonthlyCents:budgetCents,withinBudget:true}];
  const economy=options[0],premium=options.at(-1),interior=options.slice(1,-1);
  // Lead the middle option with an eligible key tariff actually present in its
  // line composition. A missing key is never inserted or repriced to force it.
  const anchored=interior.filter(r=>r.keyOffer?.quantity>0);
  const middle=anchored.length?anchored.sort(opportunityOrder)[0]:interior.sort(valueOrder)[0];
  return [{...premium,budgetTier:'premium'},...(middle?[{...middle,budgetTier:'middle'}]:[]),{...economy,budgetTier:'economy'}].map(r=>({...r,currentMonthlyCents:budgetCents,withinBudget:true}));
}

// Main sales flow: both the cap and required mobile data are mandatory.
// Prioritize key-tariff lines only among compositions meeting that requirement.
export function selectBudgetFirst(results,budgetCents,{requiredGB=0}={}){
  const seen=new Set();
  const valid=preferSamePriceAdvantages(results).filter(r=>Number.isSafeInteger(r.monthlyCents)&&r.monthlyCents>=0&&r.monthlyCents<=budgetCents&&(r.totalGB||0)>=requiredGB).sort((a,b)=>a.monthlyCents-b.monthlyCents||benefitOrder(a,b)).filter(r=>{
    const key=[r.monthlyCents,r.lines,r.totalGB,r.speedMbps,r.tv,!!r.voice,payment(r),r.termMonths,r.setupCents||0,[...features(r)].sort().join('|')].join(':');
    if(seen.has(key))return false;seen.add(key);return true;
  });
  const efficient=valid.filter(r=>!valid.some(o=>o!==r&&dominates(o,r)));
  if(!efficient.length)return [];
  const keyed=efficient.filter(r=>r.keyOffer?.quantity>0).sort((a,b)=>(b.keyOffer.quantity-a.keyOffer.quantity)||valueOrder(a,b));
  const primary=nearbyAdvantage(keyed[0]||[...efficient].sort(valueOrder)[0],efficient,budgetCents);
  const chosen=[{...primary,budgetTier:'primary'}];
  const different=r=>!chosen.some(x=>x.id===r.id||x.monthlyCents===r.monthlyCents&&x.totalGB===r.totalGB&&x.speedMbps===r.speedMbps&&x.voice===r.voice&&x.tv===r.tv);
  const economy=efficient[0];
  // Reserve the true lowest cost, then rank the remaining offers by value.
  const value=efficient.filter(r=>different(r)&&r.id!==economy.id).sort(valueOrder)[0];
  if(value){const upgraded=nearbyAdvantage(value,efficient,budgetCents);if(different(upgraded))chosen.push({...upgraded,budgetTier:'value'});}
  if(different(economy))chosen.push({...economy,budgetTier:'economy'});
  for(const r of [...efficient].sort(valueOrder)){
    if(chosen.length>=3)break;if(different(r))chosen.push({...r,budgetTier:'value'});
  }
  return chosen.map(r=>({...r,currentMonthlyCents:budgetCents,withinBudget:true}));
}

export function salesHighlights(r,economy){
  const out=[];
  if(economy&&r.totalGB>economy.totalGB)out.push(`${r.totalGB-economy.totalGB}GB a mais que ${economy.budgetTier==='value'?'a alternativa de melhor custo-benefício':economy.budgetTier==='middle'?'a oferta intermediária':'a opção econômica'}`);
  if(economy&&r.speedMbps>economy.speedMbps)out.push(`Internet de ${r.speedMbps>=1000?r.speedMbps/1000+' Giga':r.speedMbps+' Mega'}`);
  const other=features(economy||{}),extra=(r.includes||[]).find(s=>!other.has(normalized(s)));
  if(extra)out.push(extra);
  if(!out.length&&r.lines)out.push(`${r.totalGB}GB no total para ${r.lines} ${r.lines===1?'linha':'linhas'}`);
  if(!out.length&&r.speedMbps)out.push(`Internet de ${r.speedMbps>=1000?r.speedMbps/1000+' Giga':r.speedMbps+' Mega'}`);
  return out.slice(0,2);
}

export function upgradeArgument(r,baseline){
  if(!baseline||r.monthlyCents<=baseline.monthlyCents)return '';
  const gains=[];
  if(r.totalGB>baseline.totalGB)gains.push(`${r.totalGB-baseline.totalGB}GB a mais no total`);
  if(r.speedMbps>baseline.speedMbps)gains.push(`internet de ${r.speedMbps>=1000?r.speedMbps/1000+' Giga':r.speedMbps+' Mega'}`);
  const other=features(baseline),extra=(r.includes||[]).find(s=>!other.has(normalized(s)));
  if(extra)gains.push(extra);
  if(!gains.length)return '';
  const tradeoffs=[];
  if(r.totalGB<baseline.totalGB)tradeoffs.push(`a franquia passa de ${baseline.totalGB}GB para ${r.totalGB}GB no total`);
  if(r.speedMbps<baseline.speedMbps)tradeoffs.push(`a velocidade passa de ${baseline.speedMbps} para ${r.speedMbps} Mega`);
  return `Por mais ${money(r.monthlyCents-baseline.monthlyCents)}/mês em relação à ${baseline.budgetTier==='value'?'alternativa de melhor custo-benefício':baseline.budgetTier==='middle'?'oferta intermediária':'opção econômica'}: ${gains.slice(0,2).join(' e ')}.${tradeoffs.length?' Nesta troca, '+tradeoffs.join(' e ')+'.':''}`;
}

// Current spending is a reference; keep actual tariff prices and signed deltas.
export function selectNearbyTiers(results, reference){
 const valid=preferSamePriceAdvantages(results).filter(r=>Number.isSafeInteger(r.monthlyCents)&&r.monthlyCents>=0);
 const priceOrder=(a,b)=>a.monthlyCents-b.monthlyCents||benefitOrder(a,b);
 const nearestOrder=(a,b)=>Math.abs(a.monthlyCents-reference)-Math.abs(b.monthlyCents-reference)||priceOrder(a,b);
 const economy=[...valid].sort(priceOrder)[0];
 if(!economy)return [];
 const cap=Math.max(reference+1000,Math.round(reference*1.1));
 const preferred=nearbyAdvantage(economy,valid,cap);
 const chosen=[{...preferred,budgetTier:'economy'}];
 const different=r=>!chosen.some(x=>x.monthlyCents===r.monthlyCents);
 // Prefer an affordable key tariff, without consuming the customer's full bill.
 const middle=valid.filter(r=>different(r)&&r.monthlyCents<=reference&&r.keyOffer?.quantity>0).sort(priceOrder)[0];
 if(middle){const upgraded=nearbyAdvantage(middle,valid,cap);if(different(upgraded))chosen.push({...upgraded,budgetTier:'middle'});}
 // Retain a genuinely cheaper alternative when a small increase won on value.
 if(preferred.id!==economy.id)chosen.push({...economy,budgetTier:'lowest'});
 const near=valid.filter(r=>different(r)&&r.monthlyCents<=cap).sort(nearestOrder)[0];
 if(near&&chosen.length<3){const upgraded=nearbyAdvantage(near,valid,cap);if(different(upgraded))chosen.push({...upgraded,budgetTier:'nearest'});}
 // Fill with cheaper alternatives first. Never invent prices or duplicate bands.
 for(const r of [...valid].filter(r=>r.monthlyCents<=cap).sort(priceOrder)){
  if(chosen.length===3)break;if(different(r))chosen.push({...r,budgetTier:'alternative'});
 }
 return chosen.map(r=>({...r,currentMonthlyCents:reference,withinBudget:r.monthlyCents<=reference}));
}


export const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const speedText=n=>n>=1000?`${n/1000} Giga`:`${n} Mega`;
export function requiredMobileGB(s){
  const desired=s.targetGB==null||s.targetGB===''?0:integer(s.targetGB,0,20000,'GB desejados');
  const current=s.currentGB==null||s.currentGB===''?0:integer(s.currentGB,0,20000,'GB atuais');
  return s.lines?desired||current:0;
}
export function cityMatches(offer,city,uf){
  if(!offer.cities?.length)return true;
  if(!String(city||'').trim())return false;
  return offer.cities.some(entry=>{
    const match=entry.match(/\s*[-/]\s*([A-Z]{2})\s*$/),name=match?entry.slice(0,match.index):entry;
    return normalize(name)===normalize(city.replace(/\s*[-/]\s*[A-Z]{2}\s*$/i,''))&&(!uf||!match||normalize(match[1])===normalize(uf));
  });
}
const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
const today=()=>calendar.format(new Date());
export function canQuote(o,asOfDate=today()){return !!o.quoteReady&&!o.restricted&&o.kind!=='reference'&&(!o.validFrom||asOfDate>=o.validFrom)&&(!o.validUntil||asOfDate<=o.validUntil)&&Number.isSafeInteger(o.monthlyCents)&&o.monthlyCents>=0;}
export function keyMobilePlan(offers,s){
  if(s.segment!=='CNPJ'||!s.lines)return null;
  const family=s.mobileFamily||'auto';
  const candidates=offers.filter(o=>o.segment==='CNPJ'&&o.kind==='mobile'&&o.composable&&canQuote(o,s.asOfDate)&&(o.baseGB||o.totalGB)>0&&o.monthlyCents>0&&(!o.maxLines||s.lines<=o.maxLines)&&cityMatches(o,s.city,s.uf)&&(!o.requiresFiber||s.withFiber)&&(family==='auto'||o.family===family));
  return candidates.sort((a,b)=>(b.baseGB||b.totalGB)*a.monthlyCents-(a.baseGB||a.totalGB)*b.monthlyCents||a.monthlyCents-b.monthlyCents||a.id.localeCompare(b.id))[0]||null;
}
export function validateRequest(s){
  s={...s};
  if(!['CNPJ','CPF'].includes(s.segment))throw new Error('Escolha CPF ou CNPJ.');
  s.lines=integer(s.lines,0,20,'Linhas');s.targetGB=integer(s.targetGB,0,20000,'GB desejados');s.budgetCents=integer(s.budgetCents,0,100000000,'Teto mensal');
  s.speedMbps=integer(s.speedMbps,0,10000,'Velocidade');s.portLines=integer(s.portLines??0,0,s.lines,'Linhas em portabilidade');s.dependents=integer(s.dependents??0,0,10,'Dependentes extras');
  if(s.currentGB!=null&&s.currentGB!=='')s.currentGB=integer(s.currentGB,0,20000,'GB atuais');
  if(s.currentSpeedMbps!=null&&s.currentSpeedMbps!=='')s.currentSpeedMbps=integer(s.currentSpeedMbps,0,10000,'Velocidade atual');
  if(s.allowSpeedReduction)s.reductionSpeedMbps=integer(s.reductionSpeedMbps??0,0,10000,'Velocidade mínima para redução');
  if(!s.lines&&!s.withFiber)throw new Error('Escolha internet ou pelo menos uma linha móvel.');
  if(!s.lines&&s.targetGB)throw new Error('Para internet avulsa, a franquia móvel deve ser zero.');
  if(s.tv&&!s.withFiber)throw new Error('As ofertas de TV cadastradas exigem um combo com internet.');
  if(s.segment==='CPF'&&(s.convergence||s.debit||s.portLines))throw new Error('Os bônus CNPJ não se aplicam ao CPF. A franquia dos pacotes CPF já vem do book.');
  if(!s.lines&&(s.convergence||s.debit||s.portLines))throw new Error('Bônus móveis exigem linhas móveis.');
  if(s.convergence&&!s.withFiber)throw new Error('O bônus de convergência exige móvel e fibra.');
  return s;
}
export function validateProposal(r,s){
  s=validateRequest(s);
  const requiredGB=requiredMobileGB(s);
  if(r.totalGB<requiredGB)throw new Error('A oferta não atende à quantidade de GB necessária. O mínimo é '+requiredGB+'GB no total.');
  if(r.lines!==s.lines)throw new Error('A oferta precisa manter a quantidade de linhas informada.');
  if(!!r.speedMbps!==!!s.withFiber||!!r.voice!==!!s.voice||(r.tv||'')!==(s.tv||''))throw new Error('A oferta precisa manter todos os serviços solicitados.');
  if(!Number.isSafeInteger(r.monthlyCents)||r.monthlyCents<0||r.monthlyCents>s.budgetCents)throw new Error('A oferta ultrapassa o orçamento ou tem uma mensalidade inválida.');
  if(s.lines&&r.sourceOffer?.kind==='service')throw new Error('Este serviço específico não substitui o plano móvel solicitado.');
  return r;
}
function matches(o,s,{ignoreLines=false}={}){
  if(o.segment!==s.segment||!canQuote(o,s.asOfDate)||!cityMatches(o,s.city,s.uf))return false;
  if(o.portabilityOnly&&(s.portLines||0)<(o.lines||1))return false;
  const sp=o.speedMbps||0;
  if(s.withFiber?(!sp||(s.speedMbps&&(s.allowHigher?sp<s.speedMbps:sp!==s.speedMbps))):!!sp)return false;
  if((o.tv||'')!==(s.tv||''))return false;
  if(!!o.voice!==!!s.voice)return false;
  if(!ignoreLines&&(o.lines||0)+(s.dependents||0)!==s.lines)return false;
  if((o.totalGB||0)<s.targetGB&&!ignoreLines)return false;
  return true;
}
export function offerResult(o,s){
  if(!canQuote(o,s.asOfDate))throw new Error('Esta referência precisa de confirmação antes de entrar na proposta.');
  if(o.kind==='addon')throw new Error('Este item é um adicional e precisa de um plano compatível na composição.');
  if(o.portabilityOnly&&(s.portLines||0)<(o.lines||1))throw new Error('Esta oferta é exclusiva de portabilidade. Informe as linhas elegíveis.');
  if(!cityMatches(o,s.city,s.uf))throw new Error('A oferta é regional. Informe uma cidade e UF que constem na lista do book.');
  const result={id:o.id,name:o.name,segment:o.segment,lines:o.lines||0,totalGB:o.totalGB||0,speedMbps:o.speedMbps||0,tv:o.tv||'',voice:!!o.voice,monthlyCents:o.monthlyCents,components:[{name:o.name,cents:o.monthlyCents,qty:1}],rules:[...(o.rules||[])],includes:[...(o.includes||[])],sources:[{book:o.book,page:o.page},...(o.alternateSources||[])],termMonths:o.termMonths||null,unitsNote:o.unitsNote||'',annualCents:o.annualCents||0,setupCents:o.setupCents||0,sourceOffer:o};
  return {...result,offerType:offerType(o),withinBudget:result.monthlyCents<=s.budgetCents};
}
function offerType(o){return /avuls|Controle|Pós individual|Pós Família|Pós especiais|Easy Lite|Fibra Lite/.test(o.family||'')?'avulso':'combo';}
export function bestThree(results,budgetCents,{diversify=true}={}){
  const sorted=preferSamePriceAdvantages(results).sort((a,b)=>a.monthlyCents-b.monthlyCents||b.totalGB-a.totalGB||b.speedMbps-a.speedMbps||String(a.id).localeCompare(String(b.id)));
  const seen=new Set(),unique=sorted.filter(r=>{
    const key=[r.monthlyCents,r.lines,r.totalGB,r.speedMbps,r.tv,r.voice,r.offerType,r.unitsNote||'',r.includes.join('|')].join(':');
    if(seen.has(key))return false;seen.add(key);return true;
  });
  if(!unique.length)return [];
  const chosen=[unique[0]];
  // Keep the cheapest overall, and include the cheapest other commercial model
  // when both a combo and separate plans can satisfy the same request.
  if(diversify){const other=unique.find(r=>r.offerType!==chosen[0].offerType);if(other)chosen.push(other);}
  for(const r of unique){if(chosen.length===3)break;if(!chosen.includes(r))chosen.push(r);}
  return chosen.sort((a,b)=>a.monthlyCents-b.monthlyCents||unique.indexOf(a)-unique.indexOf(b)).map(r=>({...r,withinBudget:r.monthlyCents<=budgetCents}));
}
export function addExtras(r,s,offers){
  let next={...r,components:[...r.components],sources:[...r.sources],rules:[...r.rules],includes:[...r.includes]};
  const unique=[...new Set(s.addonIds||[])];
  for(const id of unique){
    const o=offers.find(x=>x.id===id);
    if(!o||!canQuote(o,s.asOfDate)||o.kind!=='addon'||o.segment!==r.segment)throw new Error('Adicional indisponível para este perfil.');
    if(o.requiresTV&&!r.tv)throw new Error(`${o.name} exige uma assinatura de TV no combo.`);
    if(o.requiresFiber&&!r.speedMbps)throw new Error(`${o.name} exige internet fibra.`);
    if(o.requiresVoice&&!r.voice)throw new Error(`${o.name} exige telefone fixo na composição.`);
    if(o.requiresMobile&&!r.lines)throw new Error(`${o.name} exige uma linha móvel.`);
    if(o.noTV&&r.tv)throw new Error('IP fixo não é compatível com os pacotes 3P/DUO com TV do book CNPJ.');
    if(r.sourceOffer?.family==='Fibra Lite')throw new Error('Fibra Lite não permite serviços adicionais.');
    next.monthlyCents+=o.monthlyCents;next.components.push({name:o.name,cents:o.monthlyCents,qty:1});next.sources.push({book:o.book,page:o.page});next.rules.push(...(o.rules||[]));next.includes.push(o.name);
  }
  next.withinBudget=next.monthlyCents<=s.budgetCents;return next;
}
export function automaticFiberTarget(offers,s){
  if(!s.autoEconomyFiber||s.newCustomer||!s.withFiber||!s.currentSpeedMbps||s.allowSpeedReduction)return s;
  // Use the closest catalog speed at or below the current service; never a
  // fabricated speed or a forced upgrade. All eligibility filters still apply.
  const eligible=offers.filter(o=>!['addon','reference','service'].includes(o.kind)&&
    (!o.requiresMobile||s.lines>0)&&matches(o,{...s,speedMbps:0,targetGB:0},{ignoreLines:true}));
  const speeds=[...new Set(eligible.map(o=>o.speedMbps).filter(n=>n>0&&n<=s.currentSpeedMbps))];
  const target=Math.max(0,...speeds);
  return target?{...s,allowSpeedReduction:true,reductionSpeedMbps:Math.max(target,s.speedMbps||0)}:s;
}
function currentBaseline(s,{required=false}={}){
  const currentGB=s.currentGB==null||s.currentGB===''?0:integer(s.currentGB,0,20000,'GB atuais');
  const currentSpeedMbps=s.currentSpeedMbps==null||s.currentSpeedMbps===''?0:integer(s.currentSpeedMbps,0,10000,'Velocidade atual');
  if(currentGB&&!s.lines)throw new Error('GB atuais exigem linhas móveis no atendimento.');
  if(currentSpeedMbps&&!s.withFiber)throw new Error('Velocidade atual exige internet no atendimento.');
  if(s.currentVoice&&!s.withFiber)throw new Error('As condições de telefone fixo cadastradas exigem internet na composição.');
  if(required&&!currentGB&&!currentSpeedMbps&&!s.currentVoice)throw new Error('Informe os GB atuais, a velocidade atual ou marque o telefone fixo atual para buscar o menor valor mantendo os dados informados.');
  const minimumSpeed=s.allowSpeedReduction?integer(s.reductionSpeedMbps||0,0,10000,'Velocidade mínima para redução'):Math.max(s.speedMbps||0,currentSpeedMbps);
  return {...s,voice:!!s.voice||(s.preserveCurrentVoice!==false&&!!s.currentVoice),currentGB,currentSpeedMbps,targetGB:s.relaxCurrentGB?s.targetGB:Math.max(s.targetGB||0,currentGB),speedMbps:minimumSpeed,allowHigher:s.allowSpeedReduction||currentSpeedMbps?true:s.allowHigher};
}
export function searchClosingOffer(offers,s,customOffers=[]){
  const requiredGB=requiredMobileGB(s);
  const baseline=currentBaseline({...automaticFiberTarget([...offers,...customOffers],s),targetGB:requiredGB,relaxCurrentGB:s.targetGB>0,strategy:'budget',approximate:false,allowGBReduction:false,allowBudgetSpeedReduction:false},{required:true});
  const options=searchOffers(offers,baseline,customOffers);
  const lowest=options.reduce((best,r)=>!best||r.monthlyCents<best.monthlyCents?r:best,null);
  return lowest?[{...lowest,budgetTier:'closing',requiredGB,desiredGB:s.targetGB,monthlySavingCents:s.budgetCents-lowest.monthlyCents,currentGB:baseline.currentGB||null,currentSpeedMbps:baseline.currentSpeedMbps||null}]:[];
}
export function searchOffers(offers,s,customOffers=[]){
  s=validateRequest(s);
  if(s.strategy==='budget-first'){
    // A positive desired allowance explicitly defines the minimum. Otherwise
    // preserve current data. Speed remains a comparison in the main flow.
    const requiredGB=requiredMobileGB(s);
    const candidates=searchOffers(offers,{...s,strategy:'budget',allCandidates:true,budgetFirstCatalog:true,
      currentGB:null,currentSpeedMbps:null,currentVoice:false,targetGB:requiredGB,speedMbps:0,
      allowHigher:true,allowSpeedReduction:false,autoEconomyFiber:false,
      allowGBReduction:false,allowBudgetSpeedReduction:false,approximate:false},customOffers);
    return selectBudgetFirst(candidates,s.budgetCents,{requiredGB}).map(r=>({...r,
      currentMonthlyCents:s.newCustomer?null:s.budgetCents,
      currentLines:s.newCustomer?null:s.lines,
      currentGB:s.currentGB||null,currentSpeedMbps:s.currentSpeedMbps||null,
      currentVoice:!!s.currentVoice,desiredGB:s.targetGB,desiredSpeedMbps:s.speedMbps,requiredGB,
      monthlySavingCents:s.newCustomer?null:s.budgetCents-r.monthlyCents}));
  }
  if(s.strategy==='closing')return searchClosingOffer(offers,s,customOffers);
  if(s.strategy==='budget'&&!s.newCustomer&&!s.adjustmentPass&&(s.allowGBReduction||s.allowBudgetSpeedReduction)){
    const strict={...s,adjustmentPass:true};
    const preserved=searchOffers(offers,strict,customOffers);
    // First preserve the current allowances. Relax only when none fit the bill.
    if(preserved.some(r=>r.monthlyCents<=s.budgetCents))return preserved;
    const variants=[];
    if(s.allowGBReduction&&s.currentGB>s.targetGB)variants.push({relaxCurrentGB:true});
    if(s.allowBudgetSpeedReduction&&s.withFiber&&s.currentSpeedMbps>s.speedMbps)variants.push({allowSpeedReduction:true,reductionSpeedMbps:Math.max(s.speedMbps,s.reductionSpeedMbps||0)});
    if(variants.length===2)variants.push({...variants[0],...variants[1]});
    const adjusted=variants.flatMap(patch=>searchOffers(offers,{...strict,...patch},customOffers));
    return (s.approximate?selectNearbyTiers:selectBudgetTiers)([...preserved,...adjusted],s.budgetCents);
  }
  if(s.strategy==='budget')s=currentBaseline(automaticFiberTarget([...offers,...customOffers],s));
  validateRequest(s);
  const budgetSearch=s.strategy==='budget';
  const all=[...offers,...customOffers],results=[];
  const keyPlan=budgetSearch?keyMobilePlan(all,s):null;
  const automatic=!s.mobileFamily||s.mobileFamily==='auto';
  const wantedFamily=automatic?'auto':s.mobileFamily;
  if(s.segment==='CNPJ'){
   const families=automatic?[...new Set(['Smart foco','Avulsos tradicionais','Móvel + MDM','Easy Lite',...customOffers.map(o=>o.family)])]:[wantedFamily];
   for(const family of families){
    if(s.budgetFirstCatalog&&(s.convergence||s.debit||s.portLines)&&family!=='Smart foco')continue;
    let plans=all.filter(o=>o.segment==='CNPJ'&&o.kind==='mobile'&&o.composable&&canQuote(o,s.asOfDate)&&o.family===family&&(!o.requiresFiber||s.withFiber)&&(!o.maxLines||s.lines<=o.maxLines)&&cityMatches(o,s.city,s.uf));
    let fixed=all.filter(o=>o.segment==='CNPJ'&&o.kind==='fixed'&&o.composable&&matches(o,s,{ignoreLines:true})&&(!o.requiresMobile||s.lines>0));
    if(family.startsWith('Minhas '))fixed=fixed.filter(o=>o.family===family);
    else fixed=fixed.filter(o=>!o.userTariff);
    if(!s.withFiber)fixed=[{id:'no-fiber',name:'Somente móvel',monthlyCents:0,speedMbps:0,segment:'CNPJ',quoteReady:true,rules:[],includes:[],book:null,page:null}];
    for(const base of fixed){
      if(!s.lines){
        try{results.push(addExtras(offerResult(base,s),s,all))}catch{}
        continue;
      }
      if(!plans.length)continue;
      const c={version:1,mobile:plans.map(p=>({id:p.id,name:p.name,cents:p.monthlyCents,gb:p.baseGB||p.totalGB,confirmed:true,source:'Catálogo do sistema',...(p.portabilityOnly?{portabilityOnly:true}:{}),...(p.portabilityBonusGB!=null?{portabilityBonusGB:(!p.portabilityBonusValidFrom||(s.asOfDate||today())>=p.portabilityBonusValidFrom)&&(!p.portabilityBonusValidUntil||(s.asOfDate||today())<=p.portabilityBonusValidUntil)?p.portabilityBonusGB:0}:{})})),fiber:s.withFiber?[{id:base.id,name:base.name,cents:base.monthlyCents,speed:base.speedMbps,confirmed:true,source:'Catálogo do sistema'}]:[],bonuses:{convergence:{gb:s.bonusPolicy?.convergenceGB??20,confirmed:true},portability:{gb:10,confirmed:true},debit:{gb:s.bonusPolicy?.debitGB??3,confirmed:true}}};
      // The active campaign's GB value comes from the eligible dated plans.
      // November's 10GB must never be reused for December's 20GB campaign.
      c.bonuses.portability.gb=Math.max(0,...c.mobile.map(p=>p.portabilityBonusGB??10));
      const automaticBonus=s.autoBonuses&&family==='Smart foco';
      const a={lines:s.lines,target:s.targetGB,speed:s.withFiber?base.speedMbps:0,budget:s.budgetCents,portLines:s.portLines||0,convergence:s.autoBonuses?automaticBonus&&s.withFiber:!!s.convergence,debit:s.autoBonuses?!!automaticBonus:!!s.debit,eligible:true};
      const addonCents=[...new Set(s.addonIds||[])].reduce((n,id)=>n+(all.find(o=>o.id===id)?.monthlyCents||0),0);
      const currentRules=c.mobile.some(p=>p.portabilityOnly||p.portabilityBonusGB!=null);
      for(const r of (budgetSearch||currentRules?allocateWithinBudget:allocate)(c,budgetSearch||currentRules?{...a,budget:(s.approximate?Math.max(s.budgetCents+1000,Math.round(s.budgetCents*1.1),base.monthlyCents+s.lines*Math.max(...plans.map(p=>p.monthlyCents))+addonCents):s.budgetCents)-addonCents,preserveCosts:!!s.approximate,keyPlanId:keyPlan?.id}:a)){
        const used=plans.filter(p=>r.counts[p.id]);
        const r0={id:base.id+'|'+Object.entries(r.counts).map(([k,v])=>k+':'+v).join('|'),name:base.name==='Somente móvel'?family:`${speedText(base.speedMbps)}${base.tv?' + TV '+base.tv:''}${base.voice?' + fixo':''} + móvel`,offerType:family==='Smart foco'||family==='Móvel + MDM'||s.withFiber&&offerType(base)==='combo'?'combo':'avulso',segment:'CNPJ',lines:r.lines,totalGB:r.totalGB,speedMbps:base.speedMbps||0,tv:base.tv||'',voice:!!base.voice,monthlyCents:r.cents,components:r.breakdown.map(p=>({name:`${p.qty} × ${plans.find(o=>o.id===p.id)?.name||p.gb+'GB'}`,cents:p.subtotal,qty:p.qty})).concat(s.withFiber?[{name:base.name,cents:base.monthlyCents,qty:1}]:[]),rules:[...(base.rules||[]),...used.flatMap(p=>p.rules||[]),...(r.bonus.total?[`GB: ${r.baseGB} de franquia + ${r.bonus.total} de bônus = ${r.totalGB} no total.`]:[])],includes:[...(base.includes||[]),...used.flatMap(p=>p.includes||[])],sources:[{book:base.book,page:base.page},...used.map(p=>({book:p.book,page:p.page}))],termMonths:Math.max(base.termMonths||0,...used.map(p=>p.termMonths||0))||null,bonus:r.bonus,sourceOffer:base};
        const streamingPerLine=Math.max(0,...used.map(p=>p.portabilityStreamingGB||0));
        r0.streamingGB=c.bonuses.portability.gb?r.bonus.portability/c.bonuses.portability.gb*streamingPerLine:0;
        if(r0.streamingGB)r0.rules.push(`${r0.streamingGB}GB exclusivos para streaming, separados dos ${r0.totalGB}GB de uso geral; não entram no mínimo de GB.`);
        if(r.bonus.debit){r0.paymentCondition=`Com débito automático · bônus de ${r.bonus.debit}GB uma vez por CNPJ`;r0.rules.push('Bônus condicionado à adesão ou manutenção do débito automático.');}
        r0.mobilePlans=used.map(p=>({id:p.id,name:p.name,quantity:r.counts[p.id],gb:p.baseGB||p.totalGB,monthlyCents:p.monthlyCents}));
        try{results.push(addExtras(r0,s,all))}catch{}
      }
    }
   }
  }
  // Separate CPF and Easy Lite contracts use confirmed standalone rates only,
  // without convergence bonuses, invented discounts or splitting closed bundles.
  if(s.withFiber&&s.lines&&!s.dependents&&(s.segment==='CPF'||(automatic||wantedFamily==='Easy Lite')&&!s.portLines&&!s.debit&&!s.convergence)){
    const mobiles=all.filter(o=>o.segment===s.segment&&o.kind==='mobile'&&canQuote(o,s.asOfDate)&&(s.segment==='CPF'||o.family==='Easy Lite')&&matches(o,{...s,withFiber:false,speedMbps:0,tv:'',voice:false}));
    const fibers=all.filter(o=>o.segment===s.segment&&o.kind==='fixed'&&canQuote(o,s.asOfDate)&&!o.requiresMobile&&o.family!=='Fibra Lite'&&!o.userTariff&&matches(o,{...s,lines:0,targetGB:0}));
    for(const m of mobiles)for(const f of fibers){
      const includes=[...(m.includes||[]),...(f.includes||[])];
      if(s.app&&!normalize(includes.join(' ')).includes(normalize(s.app)))continue;
      const fm=offerResult(f,s),mm=offerResult(m,s);
      const r={...fm,id:f.id+'|'+m.id,name:`${speedText(f.speedMbps)}${f.tv?' + TV '+f.tv:''}${f.voice?' + fixo':''} + ${m.name} · avulsos`,lines:m.lines,totalGB:m.totalGB,offerType:'avulso',monthlyCents:f.monthlyCents+m.monthlyCents,components:[...fm.components,...mm.components],rules:[...fm.rules,...mm.rules,'Contratos avulsos: soma dos preços individuais, sem desconto ou bônus de convergência.'],includes,sources:[...fm.sources,...mm.sources],unitsNote:[fm.unitsNote,mm.unitsNote].filter(Boolean).join(' · '),termMonths:Math.max(f.termMonths||0,m.termMonths||0)||null,setupCents:(f.setupCents||0)+(m.setupCents||0)};
      try{results.push(addExtras(r,s,all))}catch{}
    }
  }
  // CPF totals and fixed CNPJ combos are indivisible source packages.
  for(const o of all){
    if(o.segment!==s.segment||!canQuote(o,s.asOfDate)||o.kind==='addon'||o.kind==='reference'||o.kind==='service'||o.composable)continue;
    if(s.segment==='CNPJ'&&o.kind!=='bundle'&&o.family!=='Easy Lite'&&o.family!=='Fibra Lite')continue;
    if(s.segment==='CNPJ'&&o.family==='Easy Lite'&&!automatic&&wantedFamily!=='Easy Lite')continue;
    let use=o;
    if(s.dependents){
      if(s.segment!=='CPF'||!o.family?.startsWith('Vivo Total'))continue;
      use={...o,lines:o.lines+s.dependents,monthlyCents:o.monthlyCents+5000*s.dependents,includes:[...(o.includes||[]),`${s.dependents} dependentes extras a R$50 por mês cada`],rules:[...(o.rules||[]),'Dependentes avulsos apenas no portfólio vigente, conforme p.11.']};
    }
    if(!matches(use,{...s,dependents:0}))continue;
    if(s.app&&!normalize(use.includes.join(' ')).includes(normalize(s.app)))continue;
    if(s.segment==='CNPJ'&&(s.portLines||s.debit||s.convergence)){
      // Explicitly forbidden for closed Combos; other fixed totals are not extrapolated.
      continue;
    }
    try{
      let baseResult=offerResult(use,s);
      if(s.dependents){baseResult.name=o.name+` + ${s.dependents} dependente(s)`;baseResult.components=[{name:o.name,cents:o.monthlyCents,qty:1},{name:`${s.dependents} dependente(s) extra(s)`,cents:5000*s.dependents,qty:s.dependents}];}
      results.push(addExtras(baseResult,s,all));
    }catch{}
  }
  const eligible=preferSamePriceAdvantages(results).filter(r=>r.totalGB>=s.targetGB&&(!budgetSearch||s.allowAnnual||!r.annualCents&&!/anual/i.test(r.unitsNote||'')));
  if(budgetSearch){
    if(keyPlan)for(const r of eligible){const part=r.mobilePlans?.find(p=>p.id===keyPlan.id);if(part)r.keyOffer={...part,book:keyPlan.book,page:keyPlan.page};}
  }
  if(s.allCandidates)return eligible.filter(r=>r.monthlyCents<=s.budgetCents);
  if(s.strategy==='entry'){const prices=[...new Set(eligible.map(r=>r.monthlyCents))].sort((a,b)=>a-b);const cap=prices[Math.min(2,prices.length-1)]||0;const entry=selectBudgetTiers(eligible,cap);return entry.map((r,i)=>({...r,budgetTier:entry.length===1?'only':i===0?'premium':i===entry.length-1?'economy':'middle',currentMonthlyCents:null}));}
  return budgetSearch?(s.approximate?selectNearbyTiers:selectBudgetTiers)(eligible,s.budgetCents).map(r=>({...r,currentGB:s.currentGB||null,currentSpeedMbps:s.currentSpeedMbps||null,currentVoice:!!s.currentVoice})):bestThree(eligible,s.budgetCents,{diversify:automatic});
}


const speed=n=>n>=1000?n/1000+' Giga':n+' Mega';
export function comparisonRows(r){
 return [
  ['Valor mensal',Number.isSafeInteger(r.currentMonthlyCents)?money(r.currentMonthlyCents):'Não informado',money(r.monthlyCents)],
  ...(r.lines?[['Linhas móveis',r.currentLines!=null?String(r.currentLines):'Não informado',String(r.lines)]]:[]),
  ...(r.lines?[['GB no total',r.currentGB?r.currentGB+'GB':'Não informado',r.totalGB+'GB']]:[]),
  ...(r.streamingGB?[['Streaming exclusivo','Não informado',r.streamingGB+'GB extras · separados do uso geral']]:[]),
  ...(r.speedMbps?[['Internet',r.currentSpeedMbps?speed(r.currentSpeedMbps):'Não informada',speed(r.speedMbps)]]:[]),
  ['Telefone fixo',r.currentVoice?'Possui':'Não informado',r.voice?'Incluso':'Não incluso']
 ];
}
export function serviceChanges(r){
 const changes=[];
 if(r.currentGB&&r.totalGB<r.currentGB)changes.push(`Redução de ${r.currentGB-r.totalGB}GB: ${r.currentGB}GB → ${r.totalGB}GB no total.`);
 if(r.currentSpeedMbps&&r.speedMbps<r.currentSpeedMbps)changes.push(`Redução de velocidade: ${speed(r.currentSpeedMbps)} → ${speed(r.speedMbps)}.`);
 if(r.currentVoice&&!r.voice)changes.push('O telefone fixo atual não está incluído nesta proposta.');
 return changes;
}
export function comparisonText(r,reference='',consultant=''){
 const lines=[reference.trim(),'*Comparação da sua proposta*',''];
 const hasCurrent=Number.isSafeInteger(r.currentMonthlyCents)&&r.currentMonthlyCents>=0;
 if(hasCurrent){
  lines.push('*HOJE*');
  if(r.currentLines)lines.push('📱 '+r.currentLines+' '+(r.currentLines===1?'linha móvel':'linhas móveis'));
  if(r.currentGB)lines.push('Franquia: '+r.currentGB+'GB no total');
  if(r.currentSpeedMbps)lines.push('🌐 Internet: '+speed(r.currentSpeedMbps));
  if(r.currentVoice)lines.push('☎️ Telefone fixo incluso');
  if(!r.currentLines&&!r.currentGB&&!r.currentSpeedMbps&&!r.currentVoice)lines.push('Serviços atuais: não informados');
  lines.push('Total atual: '+money(r.currentMonthlyCents)+'/mês','');
 }
 lines.push('*COM A PROPOSTA ESCOLHIDA*');
 if(r.lines)lines.push('📱 '+r.lines+' '+(r.lines===1?'linha móvel':'linhas móveis')+' | '+r.totalGB+'GB no total');
 if(r.streamingGB)lines.push('+ '+r.streamingGB+'GB exclusivos para streaming, separados da franquia de uso geral');
 if(r.speedMbps)lines.push('🌐 Internet: '+speed(r.speedMbps));
 if(r.voice)lines.push('☎️ Telefone fixo incluso');
 if(r.tv)lines.push('📺 TV '+r.tv);
 if(r.paymentCondition)lines.push(r.paymentCondition);
 lines.push('Novo total: '+money(r.monthlyCents)+'/mês');
 if(hasCurrent){const delta=r.monthlyCents-r.currentMonthlyCents;lines.push('',delta<0?'*Economia: '+money(-delta)+' por mês ('+money(-delta*12)+' em 12 meses)*':delta>0?'*Acréscimo: '+money(delta)+' por mês*':'*Mantém o mesmo valor mensal.*');}
 lines.push(...serviceChanges(r));
 if(r.annualCents)lines.push('Plano anual: '+money(r.annualCents)+'. O valor mensal é equivalente.');
 if(r.unitsNote)lines.push('Cobrança: '+r.unitsNote);
 if(r.setupCents)lines.push('Instalação/adesão: '+money(r.setupCents));
 if(consultant.trim())lines.push('',consultant.trim());
 lines.push('','Podemos seguir com esta atualização?');
 return lines.filter(x=>x!==null).join('\n').trim();
}

// Integração da tela e do catálogo fornecido pelo sistema.
const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const POSICOES = {
  primary: 'Melhor composição',
  value: 'Melhor custo-benefício',
  economy: 'Menor mensalidade',
  premium: 'Mais benefícios',
  middle: 'Intermediária',
  only: 'Oferta disponível',
};

function numeroOpcional(value, max, label, fallback = 0) {
  if (value == null || value === '') return fallback;
  return integer(value, 0, max, label);
}

function texto(value, max, label) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > max) {
    throw new Error(`${label}: informe até ${max} caracteres.`);
  }
  return value.trim();
}

function listaIds(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !id.trim())) {
    throw new Error('Adicionais: informe uma lista de identificadores do catálogo.');
  }
  return [...new Set(value)];
}

function prepararEntrada(entrada, opcoes) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
    throw new Error('Informe os dados da simulação.');
  }
  const withFiber = entrada.withFiber === true;
  const newCustomer = entrada.newCustomer === true;
  const noBudget = newCustomer && entrada.budgetCents == null && String(entrada.budget ?? '').trim() === '';
  const segment = entrada.segment ?? 'CNPJ';
  const budgetCents = noBudget ? 100000000 : entrada.budgetCents == null
    ? parseMoney(entrada.budget ?? '') : integer(entrada.budgetCents, 0, 100000000, 'Orçamento em centavos');
  const city = texto(entrada.city, 100, 'Cidade');
  const uf = texto(entrada.uf, 2, 'UF').toUpperCase();
  if ((uf && !UFS.has(uf)) || (city && !uf)) throw new Error('Confira a UF da cidade informada.');
  if (newCustomer && (!city || !uf)) throw new Error('Informe a cidade e a UF da nova contratação.');
  const lines = numeroOpcional(entrada.lines, 20, 'Linhas');
  const currentGB = newCustomer ? null : numeroOpcional(entrada.currentGB, 20000, 'GB atuais', null);
  const currentSpeedMbps = newCustomer ? null : numeroOpcional(entrada.currentSpeedMbps, 10000, 'Velocidade atual', null);
  const voice = entrada.voice === true;
  const tv = texto(entrada.tv, 80, 'Pacote de TV');
  if ((voice || tv || currentSpeedMbps) && !withFiber) {
    throw new Error('Selecione internet para simular telefone fixo, TV ou velocidade.');
  }
  if (currentGB && !lines) throw new Error('Informe as linhas para comparar a franquia móvel.');
  const bonusPolicy = {
    convergenceGB: numeroOpcional(opcoes.bonusPolicy?.convergenceGB, 1000, 'Bônus de convergência', 20),
    debitGB: numeroOpcional(opcoes.bonusPolicy?.debitGB, 1000, 'Bônus de débito automático', 3),
  };
  return validateRequest({
    strategy: noBudget ? 'entry' : 'budget-first',
    newCustomer, noBudget, segment, budgetCents, city, uf, lines, withFiber, voice, tv,
    currentGB, currentSpeedMbps, currentVoice: !newCustomer && entrada.currentVoice === true,
    targetGB: numeroOpcional(entrada.targetGB, 20000, 'GB desejados'),
    speedMbps: withFiber ? numeroOpcional(entrada.speedMbps, 10000, 'Velocidade desejada') : 0,
    allowHigher: true,
    portLines: numeroOpcional(entrada.portLines, lines, 'Linhas em portabilidade'),
    convergence: entrada.convergence === true,
    debit: entrada.debit === true,
    allowAnnual: entrada.allowAnnual === true,
    mobileFamily: texto(entrada.mobileFamily, 80, 'Família móvel') || 'auto',
    app: texto(entrada.app, 80, 'Benefício'),
    addonIds: listaIds(entrada.addonIds),
    asOfDate: opcoes.asOfDate ?? today(),
    bonusPolicy,
  });
}

/**
 * As ofertas vêm do catálogo confiável do sistema que hospeda a tela.
 * O formato de entrada e o contrato da resposta estão no guia de integração.
 */
export function gerarPropostas(entrada, ofertas, opcoes = {}) {
  const s = prepararEntrada(entrada, opcoes);
  const reference = texto(entrada.reference, 120, 'Referência do cliente');
  const consultant = texto(entrada.consultant, 120, 'Assinatura');
  if (!Array.isArray(ofertas)) throw new Error('O catálogo deve fornecer uma lista de ofertas.');
  const catalogo = ofertas.filter(o => o && canQuote(o, s.asOfDate));
  const ativos = s.allowAnnual ? catalogo : catalogo.filter(o => !o.annualCents && !/anual/i.test(o.unitsNote || ''));
  for (const id of s.addonIds) {
    if (!ativos.some(o => o.id === id && o.kind === 'addon' && o.segment === s.segment)) {
      throw new Error('Confira os adicionais selecionados no catálogo.');
    }
  }
  const ofertasNormalizadas = ativos.map(o => {
    if (o.kind !== 'mobile' || !o.composable) return o;
    // Uma tarifa sem regra explícita de portabilidade fornece apenas a franquia base.
    return { ...o, portabilityBonusGB: o.portabilityBonusGB ?? 0 };
  });
  const resultados = searchOffers(ofertasNormalizadas, s);
  const propostas = resultados.map(resultado => {
    validateProposal(resultado, s);
    const { sourceOffer, ...proposta } = resultado;
    const sources = [...new Map(proposta.sources
      .filter(note => note.book && Number.isInteger(note.page) && note.page > 0)
      .map(note => [`${note.book}:${note.page}`, note])).values()];
    return {
      ...proposta,
      sources,
      titulo: POSICOES[proposta.budgetTier] || 'Opção disponível',
      comparacao: comparisonRows(proposta),
      alteracoes: serviceChanges(proposta),
      textoWhatsApp: comparisonText(proposta, reference, consultant),
    };
  });
  return {
    propostas,
    quantidade: propostas.length,
    minimoGB: requiredMobileGB(s),
    mensagem: propostas.length ? '' : requiredMobileGB(s) > 0
      ? 'Nenhuma oferta elegível atende à quantidade de GB necessária dentro deste orçamento.'
      : 'Nenhuma oferta elegível atende aos serviços e ao orçamento informados.',
  };
}

/**
 * Handler Fetch para a rota POST /api/propostas.
 * Execute o controle de acesso do sistema antes de encaminhar a requisição.
 */
export function criarRotaPropostas({ carregarOfertas, bonusPolicy } = {}) {
  if (typeof carregarOfertas !== 'function') {
    throw new TypeError('Informe a função que lê as ofertas do catálogo do seu sistema.');
  }
  return async function handlePropostas(request) {
    const responder = (payload, status = 200, headers = {}) => Response.json(payload, {
      status,
      headers: { 'Cache-Control': 'no-store', ...headers },
    });
    if (request.method !== 'POST') {
      return responder({ erro: 'Use POST para gerar propostas.' }, 405, { Allow: 'POST' });
    }

    let entrada;
    try {
      entrada = await request.json();
      prepararEntrada(entrada, { bonusPolicy });
    } catch (error) {
      const mensagem = error instanceof SyntaxError ? 'Envie os dados da simulação em JSON válido.' : error.message;
      return responder({ erro: mensagem }, 400);
    }

    let ofertas;
    try {
      ofertas = await carregarOfertas({ segment: entrada.segment ?? 'CNPJ', city: entrada.city ?? '', uf: entrada.uf ?? '' });
      if (!Array.isArray(ofertas)) throw new TypeError('Formato de catálogo inválido.');
    } catch {
      return responder({ erro: 'Não foi possível carregar o catálogo do sistema.' }, 503);
    }

    try {
      return responder(gerarPropostas(entrada, ofertas, { bonusPolicy }));
    } catch (error) {
      return responder({ erro: error.message || 'Não foi possível gerar a proposta.' }, 400);
    }
  };
}
