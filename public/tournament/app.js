'use strict';
const $ = s=>document.querySelector(s);
let plan=tournament;
let {rounds,move,read,breakAt,planned,total}=plan;
function usePlan(p){
  plan=p;
  ({rounds,move,read,breakAt,planned,total}=p);
  previous=null;savedView='';
}
const key='poker-trainer-tournament-clock-v1';
const pad=n=>String(n).padStart(2,'0');
const num=n=>String(n).replace(/(\d)(?=(\d{3})+$)/g,'$1\u202f');
const stamps=ms=>pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60);
const full=ms=>{
  const seconds=Math.ceil(ms/1000);
  return pad(Math.floor(seconds/3600))+':'+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
};
const blinds=r=>r?.number ? num(r.small)+' <em>/</em> '+num(r.big) : r?'Перерыв':'—';
const description=r=>r.number?'Уровень '+r.number+' · '+num(r.small)+' / '+num(r.big):'Перерыв · '+r.length/60000+' мин';
const audioButton=$('#audio'), modal=$('#modal'), startButton=$('#start'), screenButton=$('#screen');
const guide=$('#guide');
const setText=(sel,text)=>{const el=$(sel);if(el.textContent!==String(text))el.textContent=text};
const icon=(el,name)=>{const use=el.querySelector('use');if(use.getAttribute('href')!=='#'+name)use.setAttribute('href','#'+name)};
let state=move(0,false),sound=true,previous=null,savedView='',audioContext,wake=null;
function load(){
  try{
    const v=JSON.parse(localStorage.getItem(key));
    if(v?.config&&JSON.stringify(v.config)!==JSON.stringify(plan.config))usePlan(Planner.build(v.config));
    if(v && Number.isFinite(v.position) && v.position>=0 && v.position<=total &&
       (v.anchor===null || Number.isFinite(v.anchor))){
      state={position:v.position,anchor:v.anchor};
      sound=v.sound!==false;
    }
  }catch{}
}
function persist(){try{localStorage.setItem(key,JSON.stringify({...state,sound,config:plan.config}))}catch{}}
function unlock(){
  if(!sound)return;
  try{
    if(!audioContext)audioContext=new (window.AudioContext||window.webkitAudioContext)();
    if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});
  }catch{}
}
function chime(mode){
  if(!sound||!audioContext||audioContext.state!=='running')return;
  const notes=mode==='warning'?[695]:mode==='on'?[660,880]:[660,830.61,987.77,1320];
  notes.forEach((frequency,i)=>{
    const node=audioContext.createOscillator(),vol=audioContext.createGain();
    node.frequency.value=frequency;
    const t=audioContext.currentTime+i*.15,len=mode==='level' ? .72 : .32;
    vol.gain.setValueAtTime(.0001,t);
    vol.gain.exponentialRampToValueAtTime(.23,t+.012);
    vol.gain.exponentialRampToValueAtTime(.0001,t+len);
    node.connect(vol).connect(audioContext.destination);
    node.start(t);node.stop(t+len+.02);
  });
}
async function keepAwake(){
  const needed=!document.hidden && (read(state,Date.now()).running||document.body.classList.contains('focus'));
  if(!needed && wake){const old=wake;wake=null;try{await old.release()}catch{}}
  if(needed && !wake && navigator.wakeLock){
    try{
      const lock=await navigator.wakeLock.request('screen');
      wake=lock;
      lock.addEventListener('release',()=>{if(lock===wake)wake=null});
      if(!read(state,Date.now()).running&&!document.body.classList.contains('focus'))keepAwake();
    }catch{}
  }
}
function soundUI(){
  icon(audioButton,sound?'sound':'silent');
  audioButton.setAttribute('aria-pressed',String(sound));
  audioButton.title=sound?'Выключить звук':'Включить звук';
  audioButton.setAttribute('aria-label',audioButton.title);
  setText('#audio span',sound?'Звук':'Без звука');
}
function schedule(){
  $('.schedule-wrap').style.setProperty('--table-min',rounds.at(-1).big>=1000000?'540px':rounds.at(-1).big>=10000?'444px':'0px');
  let html='';
  rounds.forEach((r,i)=>{
    if(r.number===plan.levels+1)html+='<tr class="extra"><td colspan="3">Запасные уровни</td><td class="bigblind"></td></tr>';
    const when=stamps(r.offset)+' – '+stamps(r.end);
    const label=r.number?r.number:'<svg><use href="#cup"/></svg>Перерыв';
    const status=r.number?'<span class="tag">Сейчас</span>':'';
    html+='<tr data-idx="'+i+'" class="'+(r.number?'':'breakrow')+'"><td><button aria-label="Перейти: '+description(r)+'" title="Перейти к началу этого этапа"></button>'+label+status+'</td><td>'+when+'</td>'+
      '<td class="smallblind">'+(r.number?num(r.small):'—')+'</td><td class="bigblind">'+(r.number?num(r.big):'—')+
      '</td><td class="mobile-blinds">'+(r.number?blinds(r):'—')+'</td></tr>';
  });
  $('#rows').innerHTML=html;
  // The reference table shares the clock's data, but cannot change the current round.
  $('#guideRows').innerHTML=rounds.map(r=>
    '<tr><td>'+(r.number||'Пауза')+'</td><td>'+stamps(r.offset)+' – '+stamps(r.end)+
    '</td><td>'+(r.number?blinds(r):r.length/60000+' мин')+'</td></tr>'
  ).join('');
}
function renderStage(v){
  const {round:r,idx:i,running,next,finished}=v;
  let title=!r.number?'Перерыв':!r.extra?'Уровень '+r.number+' из '+plan.levels:'Уровень '+r.number+' · запасной';
  if(finished)title='Время вышло';
  setText('#level',title);
  setText('#rebuyStatus',!plan.config.rebuys?'Отключены':v.position<plan.rebuyEnd?'Открыты':'Закрыты');
  setText('#miniStakes',finished?'Время вышло':r.number?num(r.small)+' / '+num(r.big):'Перерыв');
  $('#guideRows').querySelectorAll('tr').forEach((row,j)=>{
    if(i===j&&!finished)row.setAttribute('aria-current','step');
    else row.removeAttribute('aria-current');
  });
  setText('#nowLabel',r.number?'Блайнды':'После перерыва');
  setText('#thenLabel',!r.number?'Далее':!next?'Далее':next.number?'Далее':'Перерыв');
  $('#current').innerHTML=blinds(r.number?r:next);
  $('#upcoming').innerHTML=!r.number?blinds(rounds[i+2]):next&&!next.number?next.length/60000+' мин':blinds(next);
  const biggest=Math.max(r.big,next?.big||0,r.number?0:rounds[i+2]?.big||0);
  $('.stakes').classList.toggle('long',biggest>=1000);
  $('.stakes').classList.toggle('giant',biggest>=10000);
  $('.stakes').classList.toggle('huge',biggest>=1000000);
  setText('.durationTitle',r.number?'Уровень':'Перерыв');
  setText('#length',r.length/60000+' мин');
  $('#back').disabled=i===0;$('#forward').disabled=!next;
  const label=finished?'+10 мин':running?'Пауза':v.position===r.offset?'Старт':'Продолжить';
  setText('#start span',label);
  startButton.title=label+' (Пробел)';
  icon(startButton,running?'pause':'play');
  $('#rows').querySelectorAll('[data-idx]').forEach((row,j)=>{
    row.classList.toggle('active',i===j);
    row.classList.toggle('past',i>j);
    if(i===j)row.setAttribute('aria-current','step');else row.removeAttribute('aria-current');
  });
  setText('#announce',title+'. '+(r.number?'Блайнды '+r.small+' и '+r.big+'. ':'')+(running?'Идёт отсчёт.':finished?'':'Таймер остановлен.'));
  keepAwake();
}
function tick(manual=false){
  const v=read(state,Date.now());
  if(!manual && previous && previous.running){
    if(previous.idx!==v.idx||v.finished)chime('level');
    else if(previous.left>10000&&v.left<=10000&&v.left>8500)chime('warning');
  }
  if(v.finished&&state.anchor!==null){state=move(total,false);persist()}
  const stage=[v.idx,v.running,v.finished,(!v.running && v.position===v.round.offset)].join('/');
  if(stage!==savedView){savedView=stage;renderStage(v)}
  const t=Math.ceil(v.left/1000);
  const mm=pad(Math.floor(t/60)),ss=pad(t%60);
  setText('#min',mm);setText('#sec',ss);
  setText('#miniTime',mm+':'+ss);
  if($('#cash').open)setText('#cashClock',mm+':'+ss);
  const title=mm+':'+ss+' · '+description(v.round);
  if(document.title!==title)document.title=title;
  $('#time').setAttribute('aria-label',mm+':'+ss+'. Изменить время');
  $('.table').classList.toggle('urgent',v.left<=10000&&!v.finished);
  $('#bar').style.transform='scaleX('+(v.left/v.round.length)+')';
  const before=breakAt!==null&&v.position<breakAt,onBreak=!v.round.number,extra=v.position>=planned;
  const until=before?'До перерыва':onBreak?'До продолжения':extra?'До конца уровня':'До запасных уровней';
  const delta=(before?breakAt:onBreak?v.round.end:extra?v.round.end:planned)-v.position;
  setText('#untilLabel',until);setText('#until',full(delta));
  setText('.wide-info span',until+'  '+full(delta));
  icon($('.until'),before||onBreak?'cup':'clock');icon($('.wide-info'),before||onBreak?'cup':'clock');
  previous=v;
}
function set(position,running){
  state=move(position,running,Date.now());persist();tick(true);
}
function toggle(){
  unlock();
  const v=read(state,Date.now());
  if(v.finished)set(v.round.offset,true);
  else set(v.position,!v.running);
}
function jump(offset){
  const v=read(state,Date.now());
  const target=rounds[v.idx+offset];
  if(target)set(target.offset,v.running);
}
let pending;
function ask(type,index){
  const v=read(state,Date.now());
  const edit=type==='edit',reset=type==='reset';
  pending={type,index,initial:v.idx};
  setText('#modalTitle',reset?'Сбросить таймер?':edit?'Время на таймере':'Перейти к началу этапа?');
  setText('#info',reset?'Отсчёт остановится. Банк очков сохранится. Снова будет первый уровень с блайндами '+num(rounds[0].small)+' / '+num(rounds[0].big)+'.':edit?
    description(v.round)+' · до '+(v.round.length/60000)+' минут':description(rounds[index])+' · '+stamps(rounds[index].offset)+' от начала турнира.');
  setText('#apply',reset?'Сбросить':edit?'Сохранить':'Перейти');
  $('#edit').hidden=!edit;
  setText('.error','');
  const t=Math.ceil(v.left/1000);
  for(const [id,val] of [['#minutes',Math.floor(t/60)],['#seconds',t%60]]){
    $(id).disabled=!edit;$(id).value=pad(val);
  }
  modal.showModal();
  if(edit){$('#minutes').focus();$('#minutes').select()}else $('.cancel').focus();
}
$('#form').addEventListener('submit',event=>{
  event.preventDefault();
  const v=read(state,Date.now());
  if(pending.type==='edit'){
    const mm=Number($('#minutes').value),ss=Number($('#seconds').value),time=(mm*60+ss)*1000;
    if(pending.initial!==v.idx){setText('.error','Уровень сменился. Откройте таймер заново.');return}
    if(ss>=60||time<=0||time>v.round.length){setText('.error','Введите время от 00:01 до '+v.round.length/60000+':00.');return}
    set(v.round.end-time,v.running);
  }else if(pending.type==='reset')set(0,false);
  else {set(rounds[pending.index].offset,v.running);window.scrollTo(0,0)}
  modal.close();
});
for(const btn of [$('.cancel'),$('.close')])btn.onclick=()=>modal.close();
for(const input of [$('#minutes'),$('#seconds')])input.addEventListener('focus',()=>input.select());
modal.onclick=e=>{if(e.target===modal){
  const r=modal.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
}};
function focusView(enable){
  document.body.classList.toggle('focus',enable);
  screenButton.setAttribute('aria-pressed',String(enable));
  icon(screenButton,enable?'collapse':'expand');
  const name=enable?'Свернуть':'На весь экран';
  screenButton.title=name+' (F)';
  screenButton.setAttribute('aria-label',name);
  setText('#screen span',name);
  window.scrollTo(0,0);keepAwake();
}
async function fullscreen(){
  if(document.body.classList.contains('focus')){
    focusView(false);
    if(document.fullscreenElement){try{await document.exitFullscreen()}catch{}}
  }else{
    focusView(true);
    try{await document.documentElement.requestFullscreen?.()}catch{}
  }
}
document.addEventListener('fullscreenchange',()=>focusView(Boolean(document.fullscreenElement)));
screenButton.onclick=fullscreen;
$('#showGuide').onclick=()=>{
  $('#guideSchedule').open=false;$('#stockDetails').open=false;
  guide.showModal();
  $('.guide-body').scrollTop=0;
};
$('#closeGuide').onclick=()=>guide.close();
guide.onclick=event=>{
  if(event.target!==guide)return;
  const rect=guide.getBoundingClientRect();
  if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)guide.close();
};
$('#time').onclick=()=>ask('edit');
$('#reset').onclick=()=>ask('reset');
startButton.onclick=toggle;
$('#back').onclick=()=>jump(-1);
$('#forward').onclick=()=>jump(1);
$('#rows').onclick=e=>{
  const target=e.target.closest('[data-idx]');
  if(target)ask('jump',Number(target.dataset.idx));
};
audioButton.onclick=()=>{sound=!sound;soundUI();persist();if(sound){unlock();chime('on')}};
document.addEventListener('pointerdown',unlock,{passive:true});
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||modal.open||guide.open||$('#setup').open||$('#cash').open||$('#cashConfirm').open)return;
  if(e.code==='Space'&&e.target.closest?.('button,a,input,select,textarea,[contenteditable]'))return;
  if(e.repeat){if(e.code==='Space')e.preventDefault();return}
  unlock();
  if(e.code==='Space'){e.preventDefault();toggle()}
  else if(e.code==='KeyF'){e.preventDefault();fullscreen()}
  else if(e.key==='Escape'&&document.body.classList.contains('focus')&&!document.fullscreenElement)focusView(false);
});
document.addEventListener('visibilitychange',()=>{tick();keepAwake()});
window.addEventListener('storage',e=>{if(e.key===key){
    const old=plan;
    load();
    if(plan!==old){
      if(modal.open)modal.close();
      schedule();renderGuide();
    }
    soundUI();tick(true);
  }});
load();schedule();renderGuide();bindSettings();soundUI();tick(true);setInterval(()=>tick(false),200);
