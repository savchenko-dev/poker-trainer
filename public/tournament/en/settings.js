'use strict';
function escapeCode(s){
  return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
function ru(n,one,few,many){
  return num(n)+' '+(n===1?one:many);
}
const peopleText=n=>ru(n,'player','players','players');
const piecesText=n=>ru(n,'chip','chips','chips');
const elapsedText=n=>[Math.floor(n/60)?Math.floor(n/60)+' h':'',n%60?n%60+' min':''].filter(Boolean).join(' ');
const depthText=n=>n.toLocaleString('en-US',{maximumFractionDigits:1})+' BB';
const fmtPair=r=>num(r.small)+' / '+num(r.big);
const buyPack=p=>p.inventory.filter(ch=>ch.buy).map(ch=>ch.buy+' × '+num(ch.value)+(ch.code?' ('+ch.code+')':'')).join(' + ');
const inkFor=color=>{
  const [r,g,b]=color.slice(1).match(/../g).map(x=>parseInt(x,16));
  return .299*r+.587*g+.114*b>145?'#101716':'#fff';
};
function chipIcon(ch){
  const style=ch.color;
  const long=ch.value>999;
  return '<span class="chip'+(long?' chip-wide':'')+'" data-chip-color="'+style+'">'+num(ch.value)+'</span>'+
    (ch.code?'<span class="chip-code">'+escapeCode(ch.code)+'</span>':'');
}
function describePlan(p){
  const c=p.config,all=c.players*p.stack,extra=p.rounds.slice(-2);
  const adjusted=p.rounds.find(r=>r.number===p.levels).length/60000;
  const meta=peopleText(c.players)+' · '+elapsedText(c.minutes)+' · '+ru(p.levels,'level','levels','levels')+' at '+c.level+' min';
  const timing=adjusted===c.level?'':'Last planned level lasts '+adjusted+' min.';
  const rule=c.rebuys?'After losing all chips, rebuy until '+stamps(p.rebuyEnd)+' from start. Limit per player — '+ru(c.rebuys,'rebuy','rebuys','rebuys')+'.':'No rebuys.';
  const pool='Starting total in play: '+num(all)+(c.rebuys?'. Including all rebuys — '+num(all*(c.rebuys+1)):'')+'.';
  const pause=c.pause?'Break from '+stamps(p.breakAt)+' to '+stamps(p.breakAt+c.pause*60000)+' from start.':'No break.';
  const overtime='If after '+elapsedText(c.minutes)+' there is no winner, extra blinds are — '+fmtPair(extra[0])+' and '+fmtPair(extra[1])+', 10 min each.';
  return {meta,rule,pool,pause,timing,overtime};
}
function paintChips(container){
  container.querySelectorAll('[data-chip-color]').forEach(chip=>{
    chip.style.setProperty('--chip',chip.dataset.chipColor);
    chip.style.color=inkFor(chip.dataset.chipColor);
  });
}
function renderGuide(){
  const p=plan,c=p.config,info=describePlan(p);
  setText('.game-meta',info.meta+(info.timing?' · '+info.timing:''));
  $('#stackSummary').innerHTML='<div>Starting stack<strong>'+num(p.stack)+'</strong><span>'+piecesText(p.pieces)+' · '+depthText(p.depth)+'</span></div>'+
    '<div>Rebuy<strong>'+(c.rebuys?num(p.stack):'—')+'</strong><span>'+(c.rebuys?piecesText(p.buyPieces):'No rebuys')+'</span></div>';
  $('#stackRows').innerHTML=p.inventory.filter(x=>x.start).map(ch=>
    '<tr><th scope="row">'+chipIcon(ch)+'</th><td>'+ch.start+' pcs</td><td>'+num(ch.start*ch.value)+'</td><td>'+num(ch.dealt)+' pcs</td></tr>').join('');
  $('#stackTotals').innerHTML='<tr><th scope="row">Total</th><td>'+num(p.pieces)+' pcs</td><td>'+num(p.stack)+'</td><td>'+num(p.pieces*c.players)+' pcs</td></tr>';
  $('#stockRows').innerHTML=p.inventory.map(ch=>'<tr><th scope="row">'+chipIcon(ch)+'</th><td>'+num(ch.count)+'</td><td>'+num(ch.dealt)+'</td><td>'+num(ch.reserve)+'</td><td>'+num(ch.rest)+'</td></tr>').join('');
  paintChips($('#guide'));
  setText('#buyRules',(c.rebuys?'One rebuy — '+buyPack(p)+'. ':'')+info.rule);
  setText('#pool',info.pool);
  setText('#blindRules','First blinds — '+fmtPair(rounds[0])+'. After the alert, use new blinds from the next hand. '+info.pause);
  setText('#extraRules',info.overtime);
  setText('.foot','New blinds apply from the next hand. '+info.timing+' '+info.overtime);
}
function bindSettings(){
  const dlg=$('#setup'),form=$('#setupForm'),list=$('#inventory'),commit=$('#commit');
  let editing,proposal,confirmReset=false,original;
  const basic={people:'players',levelMins:'level',breakMins:'pause',rebuys:'rebuys',cutoff:'cutoff',target:'target',firstSmall:'small'};
  const palette=['#e6e4dd','#ad4640','#217d5b','#345a9c','#7e56b3','#ce8f20','#373739','#dc6498'];
  function fill(c){
    editing=c.chips.map(ch=>({...ch}));
    for(const id in basic)$('#'+id).value=['cutoff','target','firstSmall'].includes(id)&&!c[basic[id]]?'':c[basic[id]];
    $('#hours').value=Math.floor(c.minutes/60);$('#mins').value=c.minutes%60;
    $('#manual').open=!!(c.target||c.small);
    rowsUI();recalculate();
  }
  function rowsUI(){
    list.innerHTML=editing.map((ch,i)=>{
      const a=' chips '+(i+1);
      return '<div class="chip-line" data-chip="'+i+'">'+
        '<input aria-label="Color'+a+'" title="Chip color" type="color" data-field="color" value="'+ch.color+'">'+
        '<input aria-label="Code'+a+'" data-field="code" maxlength="16" placeholder="Code" value="'+escapeCode(ch.code)+'">'+
        '<input aria-label="Value'+a+'" data-field="value" type="number" inputmode="numeric" min="1" value="'+ch.value+'">'+
        '<input aria-label="Chip count, row '+(i+1)+'" data-field="count" type="number" inputmode="numeric" min="0" value="'+ch.count+'">'+
        '<button class="remove-chip" type="button" aria-label="Remove denomination, row '+(i+1)+'" '+(editing.length===1?'disabled':'')+'><svg><use href="#close"/></svg></button></div>';
    }).join('');
    $('#addDenom').disabled=editing.length>=20;
  }
  function getNumber(id,optional=false,emptyZero=false){
    const el=$('#'+id);
    if(el.validity?.badInput)throw new Error('Check the number fields.');
    if(el.value==='')return optional||emptyZero?0:NaN;
    const value=Number(el.value);
    if(optional&&value<=0)throw new Error('Leave blank for automatic selection. Enter a positive number for manual selection.');
    return value;
  }
  function readForm(){
    const c={};
    for(const id in basic)c[basic[id]]=getNumber(id,['cutoff','target','firstSmall'].includes(id));
    const h=getNumber('hours',false,true),m=getNumber('mins',false,true);
    if(!Number.isInteger(h)||h<0||h>24||!Number.isInteger(m)||m<0||m>59)throw new Error('Enter hours from 0 to 24 and minutes from 0 to 59.');
    c.minutes=60*h+m;c.chips=editing.map(ch=>({...ch,value:ch.value===''?NaN:Number(ch.value),count:ch.count===''?NaN:Number(ch.count)}));
    return c;
  }
  function preview(p){
    const c=p.config,info=describePlan(p),start=fmtPair(p.rounds[0]),extra=p.rounds.at(-3);
    const reserve=p.inventory.reduce((s,x)=>s+x.reserve,0),left=p.inventory.reduce((s,x)=>s+x.rest,0);
    const details=[['First blinds',start],['Last planned blinds',fmtPair(extra)],['Levels',p.levels],['Break',c.pause?stamps(p.breakAt)+' – '+stamps(p.breakAt+c.pause*60000):'None'],['Rebuys until',c.rebuys?stamps(p.rebuyEnd):'None']];
    const lines=p.inventory.map(ch=>'<tr><th scope="row">'+chipIcon(ch)+'</th><td>'+num(ch.start)+'</td><td>'+num(ch.buy)+'</td><td>'+num(ch.rest)+'</td></tr>').join('');
    $('#preview').innerHTML='<strong class="proposed-stack">'+num(p.stack)+'</strong><p>'+piecesText(p.pieces)+' per player · '+depthText(p.depth)+'</p>'+
      '<dl>'+details.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('')+'</dl>'+
      '<div class="sheet-scroll"><table aria-label="Chips per stack and rebuy"><thead><tr><th>Chip</th><th>Stack</th><th>Rebuy</th><th>Remaining</th></tr></thead><tbody>'+lines+'</tbody></table></div>'+
      '<p class="hint">In play — '+num(p.pieces*c.players)+' pcs. Reserve — '+num(reserve)+' pcs. Left — '+num(left)+' pcs</p>'+
      (c.rebuys?'<p class="hint">The Rebuy column shows chips for one rebuy. Total reserve: '+ru(c.players*c.rebuys,'rebuy','rebuys','rebuys')+' at '+num(p.stack)+'.</p>':'')+
      (info.timing?'<p class="hint">'+info.timing+'</p>':'')+p.warnings.map(w=>'<p class="notice">'+w+'</p>').join('');
    paintChips($('#preview'));
  }
  function recalculate(){
    confirmReset=false;$('#startOver').hidden=true;
    commit.textContent='Apply';
    const feedback=$('#feedback');
    try{
      proposal=Planner.build(readForm());
      formatPicker.match(proposal.config);
      preview(proposal);
      commit.disabled=false;
      feedback.classList.remove('invalid');
      feedback.textContent='Stack '+num(proposal.stack)+' · '+fmtPair(proposal.rounds[0])+' · '+elapsedText(proposal.config.minutes);
    }catch(error){
      proposal=null;commit.disabled=true;feedback.classList.add('invalid');
      feedback.textContent=error.message;$('#preview').textContent='Check chip inventory and tournament settings.';
    }
  }
  $('#settings').onclick=()=>{
    original=JSON.stringify(plan.config);fill(plan.config);dlg.showModal();$('.setup-body').scrollTop=0;
  };
  $('#setupClose').onclick=$('#discard').onclick=()=>dlg.close();
  const formatPicker=bindFormats(settings => fill({
    players:Number($('#people').value),chips:editing,target:0,small:0,...settings
  }));
  $('#formatShortcut').onclick=$('#settings').onclick;
  $('#example').onclick=()=>{formatPicker.reset();fill(Planner.defaults())};
  $('#addDenom').onclick=()=>{
    if(editing.length>=20)return;
    editing.push({value:'',count:'',code:'',color:palette[editing.length%palette.length]});
    rowsUI();recalculate();list.querySelector('.chip-line:last-child [data-field=value]').focus();
  };
  list.onclick=e=>{
    const btn=e.target.closest('.remove-chip');
    if(!btn||editing.length===1)return;
    editing.splice(Number(btn.closest('[data-chip]').dataset.chip),1);rowsUI();recalculate();
  };
  form.addEventListener('input',e=>{
    const row=e.target.closest('[data-chip]');
    if(row)editing[Number(row.dataset.chip)][e.target.dataset.field]=e.target.value;
    if(e.target.id!=='format')recalculate();
  });
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if(!proposal)return;
    if(JSON.stringify(plan.config)===JSON.stringify(proposal.config)){dlg.close();return}
    const sameSchedule=JSON.stringify(plan.rounds)===JSON.stringify(proposal.rounds);
    if(!sameSchedule&&!confirmReset&&(state.anchor!==null||state.position!==0||JSON.stringify(plan.config)!==original)){
      confirmReset=true;$('#startOver').hidden=false;
      commit.textContent='Reset and apply';
      return;
    }
    usePlan(proposal);schedule();renderGuide();
    if(sameSchedule){persist();tick(true)}else set(0,false);
    dlg.close();window.scrollTo(0,0);
  });
  $('#savePdf').onclick=event=>{event.preventDefault();downloadPlan(plan)};
}
