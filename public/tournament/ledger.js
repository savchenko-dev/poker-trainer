'use strict';
const Accounts=(()=>{
  const presets=[[100],[70,30],[50,30,20],[40,30,20,10]];
  const sum=arr=>arr.reduce((a,b)=>a+b,0);
  function fresh(plan,prior=null){
    const {players,rebuys}=plan.config;
    return {
      entry:prior?.entry||'',rebuy:prior?.rebuy||'',
      limit:rebuys,stack:plan.stack,mode:'places',
      players:Array.from({length:players},(_,i)=>({
        name:prior?.players[i]?.name||'',buys:0,paid:'',manual:'',chips:''
      })),
      places:presets[players===2?0:Math.min(players-1,2)].map(pct=>({id:'',pct:String(pct)})),
      transfers:[]
    };
  }
  // Integer hundredths are used throughout. No floating-point price arithmetic.
  function pristine(b){
    const original=fresh({config:{players:b.players.length,rebuys:b.limit},stack:b.stack});
    return JSON.stringify(b)===JSON.stringify(original);
  }
  function amount(value){
    const s=String(value??'').replace(/[\s\u202f]/g,'').replace(',','.');
    if(!s)return 0;
    if(!/^(?:\d{1,10}(?:\.\d{0,2})?|\.\d{1,2})$/.test(s))return null;
    const [n,frac='']=s.split('.');
    return Number(n||0)*100+Number(frac.padEnd(2,'0'));
  }
  function inputValue(n){
    return String(Math.trunc(n/100))+(n%100?','+String(n%100).padStart(2,'0'):'');
  }
  const chipCount=s=>/^\d{0,14}$/.test(s=String(s).replace(/\s/g,''))?Number(s):null;
  function split(pot,weights){
    const denom=weights.reduce((s,w)=>s+BigInt(w),0n);
    if(denom===0n)return weights.map(()=>0);
    const raw=weights.map(w=>BigInt(pot)*BigInt(w));
    const result=raw.map(n=>Number(n/denom));
    const order=raw.map((n,i)=>({i,r:n%denom})).sort((a,b)=>a.r===b.r?a.i-b.i:a.r>b.r?-1:1);
    const extra=pot-sum(result);
    for(let i=0;i<extra;i++)result[order[i].i]++;
    return result;
  }
  function names(b){
    const a=b.players.map((p,i)=>p.name.trim()||'Игрок '+(i+1));
    return a.map((name,i)=>a.indexOf(name)!==a.lastIndexOf(name)||name==='Общий резерв'?name+' · №'+(i+1):name);
  }
  // Positive balances receive funds. The last account is the shared cash box.
  function settle(net,paid,history){
    const balances=net.map((x,i)=>x+paid[i]);
    balances.push(-sum(paid));
    for(const tx of history){
      balances[tx.from]+=tx.value;
      balances[tx.to]-=tx.value;
    }
    if(sum(balances)!==0)throw new Error('Ошибка в балансе выплат');
    const ids=balances.map((_,i)=>i);
    const send=ids.filter(i=>balances[i]<0).sort((a,b)=>balances[a]-balances[b]);
    const get=ids.filter(i=>balances[i]>0).sort((a,b)=>balances[b]-balances[a]);
    const left=balances.slice(),pending=[];
    let i=0,j=0;
    while(i<send.length&&j<get.length){
      const from=send[i],to=get[j],value=Math.min(-left[from],left[to]);
      pending.push({from,to,value});
      left[from]+=value;left[to]-=value;
      if(!left[from])i++;
      if(!left[to])j++;
    }
    return {balances,pending};
  }
  function calculate(b){
    const entry=amount(b.entry),rebuy=b.limit?(b.rebuy.trim()===''?entry:amount(b.rebuy)):0;
    const count=sum(b.players.map(p=>p.buys));
    const issued=b.stack*(b.players.length+count);
    const paid=b.players.map(p=>amount(p.paid));
    const fees=b.players.map(p=>(entry||0)+(rebuy||0)*p.buys);
    const pot=sum(fees),collected=sum(paid);
    const payout=fees.map(()=>0);
    const labels=names(b);
    let inputError='',error='',shares=[],weights=[];
    if(entry===null||rebuy===null)inputError='Укажите сумму взноса и докупа с точностью до двух знаков после запятой.';
    else if(!pot)inputError='Укажите количество очков за вход на вкладке «Взносы».';
    else if(paid.some(x=>x===null))inputError='Проверьте суммы в столбце «Внесено». Допустимо до двух знаков после запятой.';
    else if(paid.some((x,i)=>x>fees[i])){
      const k=paid.findIndex((x,i)=>x>fees[i]);
      inputError='У игрока «'+labels[k]+'» внесено больше суммы входа и докупов. Проверьте взносы.';
    }
    if(b.mode==='places'){
      weights=b.places.map(row=>amount(row.pct));
      const ids=b.places.map(row=>row.id===''?-1:Number(row.id));
      if(weights.some(w=>!w||w>10000))error='Укажите положительную долю до 100% для каждого места.';
      else if(sum(weights)!==10000)error='Сумма долей должна быть 100%. Сейчас '+inputValue(sum(weights))+'%.';
      else{
        shares=split(pot,weights);
        if(ids.some(i=>!Number.isInteger(i)||i<0||i>=payout.length))error='Выберите игрока для каждого призового места.';
        else if(new Set(ids).size!==ids.length)error='Один игрок не может занять два призовых места.';
        else ids.forEach((id,i)=>{payout[id]=shares[i]});
      }
    }else if(b.mode==='chips'){
      weights=b.players.map(p=>chipCount(p.chips));
      if(weights.includes(null))error='Введите целое количество фишек по номиналу, без дробных значений.';
      else if(sum(weights)!==issued)error='Сумма стеков должна совпасть с общим номиналом выданных фишек.';
      else split(pot,weights).forEach((x,i)=>{payout[i]=x});
    }else{
      weights=b.players.map(p=>amount(p.manual));
      if(weights.includes(null))error='Введите неотрицательные суммы выплат с точностью до двух знаков.';
      else if(sum(weights)!==pot)error='Сумма начислений должна совпасть с банком.';
      else weights.forEach((x,i)=>{payout[i]=x});
    }
    const valid=!inputError&&!error;
    const net=valid?payout.map((v,i)=>v-fees[i]):[];
    const result=valid?settle(net,paid,b.transfers):{pending:[],balances:[]};
    return {labels,entry,rebuy,fees,count,issued,pot,paid,collected,payout,shares,weights,net,valid,inputError,error,...result};
  }
  function restore(raw){
    const b=JSON.parse(raw);
    if(!b||!['places','manual','chips'].includes(b.mode)||
      !Array.isArray(b.players)||b.players.length<2||b.players.length>100||
      !Array.isArray(b.places)||!b.places.length||b.places.length>b.players.length||
      !Number.isSafeInteger(b.stack)||b.stack<=0||!Number.isInteger(b.limit)||b.limit<0||b.limit>3||
      typeof b.entry!=='string'||typeof b.rebuy!=='string'||!Array.isArray(b.transfers))return null;
    for(const p of b.players){
      if(!Number.isInteger(p.buys)||p.buys<0||p.buys>b.limit||[p.name,p.paid,p.chips,p.manual].some(x=>typeof x!=='string'))return null;
    }
    if(b.places.some(t=>typeof t.pct!=='string'||typeof t.id!=='string'))return null;
    if(b.transfers.some(t=>![t.from,t.to].every(i=>Number.isInteger(i)&&i>=0&&i<=b.players.length)||t.from===t.to||!Number.isSafeInteger(t.value)||t.value<=0))return null;
    delete b.currency;
    return b;
  }
  return {fresh,pristine,presets,amount,inputValue,calculate,restore,split,settle,sum};
})();
if(typeof module!=='undefined')module.exports=Accounts;
