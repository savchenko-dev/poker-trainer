'use strict';
(()=>{
  const A=Accounts, esc=escapeCode, dlg=$('#cash'), confirmBox=$('#cashConfirm');
  const storageKey='poker-trainer-tournament-points-v1';
  const player=(i)=>'Игрок '+(i+1);
  let tab='fees',book=A.fresh(plan),calc,confirmAction=null,copyTimer,lastRaw;
  const money=(n,unit=true)=>{
    if(n===null||n===undefined)return '—';
    return (n<0?'−':'')+num(Math.trunc(Math.abs(n)/100))+(n%100?','+pad(Math.abs(n)%100):'')+(unit?' '+'очк.':'');
  };
  const signed=n=>(n>0?'+':'')+money(n,false);
  function storageError(){
    $('#cashStorage').hidden=false;
    setText('#cashStorage','Автосохранение недоступно. Скопируйте итоги перед закрытием страницы.');
  }
  function badge(){
    const info=A.calculate(book);
    const active=!!(info.pot&&info.entry!==null&&info.rebuy!==null);
    const amount=active?money(info.pot):'';
    setText('#cashBadge',amount);
    $('#cashBadge').hidden=!active||amount.length>13;
    $('#openCash').title='Банк очков'+(amount?' · '+amount:'');
    $('#openCash').setAttribute('aria-label',$('#openCash').title);
  }
  function loadBook(raw){
    lastRaw=raw;
    $('#cashStorage').hidden=true;
    if(raw===null){book=A.fresh(plan);return}
    try{
      const restored=A.restore(raw);
      if(restored){book=restored;return}
    }catch{}
    book=A.fresh(plan);
    $('#cashStorage').hidden=false;
    setText('#cashStorage','Не удалось восстановить банк. Можно начать новый расчёт.');
  }
  function save(){
    badge();
    try{
      const current=localStorage.getItem(storageKey);
      if(current!==lastRaw){
        loadBook(current);badge();
        $('#cashStorage').hidden=false;
        setText('#cashStorage','Банк изменился в другой вкладке. Повторите действие.');
        return false;
      }
      const raw=JSON.stringify(book);
      localStorage.setItem(storageKey,raw);
      lastRaw=raw;
      $('#cashStorage').hidden=true;
      return true;
    }catch{storageError();return true}
  }
  try{
    loadBook(localStorage.getItem(storageKey));
  }catch{storageError()}
  badge();
  const mismatch=()=>book.players.length!==plan.config.players||book.stack!==plan.stack||book.limit!==plan.config.rebuys;
  function syncMessage(){
    const different=mismatch();
    $('#cashMismatch').hidden=!different;
    if(!different)return;
    const s=book.players.length;
    const safe=book.players.every((p,i)=>p.buys<=plan.config.rebuys&&
      (i<plan.config.players||!(p.buys||p.chips||p.manual||p.paid)))&&
      !book.places.some(t=>t.id!==''&&Number(t.id)>=plan.config.players)&&book.transfers.length===0;
    $('#syncBook').hidden=!safe;
    setText('#mismatchText','Настройки турнира изменились. В банке сохранены прежние параметры — '+peopleText(s)+
      ', стек '+num(book.stack)+', лимит докупов '+book.limit+'. '+
      (safe?'Можно обновить их по таймеру.':'Чтобы сохранить прежний расчёт, скачайте итоги перед созданием нового банка.'));
  }
  function confirm(title,body,button,action){
    setText('#cashConfirmTitle',title);setText('#cashConfirmBody',body);
    setText('#cashAccept',button);confirmAction=action;confirmBox.showModal();
  }
  $('#cashCancel').onclick=()=>confirmBox.close();
  $('#cashAccept').onclick=()=>{const fn=confirmAction;confirmAction=null;confirmBox.close();if(fn)fn()};
  $('#newBook').onclick=()=>confirm('Создать новый банк?',
    'Взносы, отмеченные докупы, призы и переводы текущей игры будут очищены. Сохранятся имена и размеры взносов. Число мест возьмём из настроек турнира. Таймер не изменится.',
    'Создать',()=>{book=A.fresh(plan,book);save();switchTo('fees')});
  $('#syncBook').onclick=()=>confirm('Обновить параметры банка?',
    peopleText(plan.config.players)+' · стек '+num(plan.stack)+' · лимит докупов '+plan.config.rebuys+
    '. Сохраним записи оставшихся игроков и пересчитаем банк. Удалённые места и их имена исчезнут.',
    'Обновить',()=>{
      const aligned=A.fresh(plan);
      book.players=aligned.players.map((p,i)=>book.players[i]||p);
      book.limit=aligned.limit;book.stack=aligned.stack;
      book.places=book.places.slice(0,book.players.length);
      save();switchTo('fees');
    });
  function describeAccount(i){return i===book.players.length?'Общий резерв':calc.labels[i]}
  function paintStats(){
    const correct=calc.entry!==null&&calc.rebuy!==null;
    setText('#potValue',correct?money(calc.pot):'—');
    const final=tab==='totals'&&calc.valid;
    setText('#gotLabel',final?'В общем резерве сейчас':'Сдано в общий резерв');
    setText('#dueLabel',final?'Осталось передать':'Вне резерва');
    setText('#gotValue',final?money(-calc.balances.at(-1)):calc.paid.includes(null)?'—':money(calc.collected));
    setText('#dueValue',final?money(A.sum(calc.pending.map(t=>t.value))):correct&&!calc.paid.includes(null)?money(calc.pot-calc.collected):'—');
    $('#cashAction').disabled=false;
    $('#cashFile').hidden=tab!=='totals'||!calc.valid;
    syncMessage();
  }
  function markInvalid(el,invalid){
    if(invalid)el.setAttribute('aria-invalid','true');else el.removeAttribute('aria-invalid');
  }
  function drawFees(){
    $('#entryFee').value=book.entry;$('#buyFee').value=book.rebuy;
    $('#buyFee').disabled=!book.limit;
    $('#feeRows').innerHTML=book.players.map((p,i)=>{
      const person=player(i);
      return '<div class="fee-grid fee-row" data-id="'+i+'">'+
        '<label class="fee-name"><span>'+(i+1)+'</span><input type="text" autocomplete="off" maxlength="30" data-k="name" aria-label="Имя, место '+(i+1)+'" placeholder="'+person+'" value="'+esc(p.name)+'"></label>'+
        '<div class="fee-step"><button type="button" data-buy="-1" aria-label="Убрать докуп, '+person+'">−</button><b class="buy-number"></b><button type="button" data-buy="1" aria-label="Добавить докуп, '+person+'">+</button></div>'+
        '<strong class="fee-total"></strong>'+
        '<div class="fee-paid"><input type="text" maxlength="16" autocomplete="off" inputmode="decimal" aria-label="Внесено, '+person+'" data-k="paid" value="'+esc(p.paid)+'" placeholder="0">'+
        '<button type="button" data-full="yes"><svg aria-hidden="true"><use href="#checkPaid"/></svg></button></div></div>';
    }).join('');
  }
  function updateFees(){
    setText('#cashRosterTitle',peopleText(book.players.length)+' · '+ru(calc.count,'докуп','докупа','докупов'));
    $('#collectAll').disabled=!calc.pot||calc.entry===null||calc.rebuy===null||calc.paid.every((n,i)=>n===calc.fees[i]);
    $('#buyFee').placeholder=book.limit?book.entry||'Как вход':'Нет';
    markInvalid($('#entryFee'),calc.entry===null);
    markInvalid($('#buyFee'),calc.rebuy===null);
    $('#feeRows').querySelectorAll('.fee-row').forEach((row,i)=>{
      const p=book.players[i],fee=calc.fees[i],paid=calc.paid[i],isFull=fee>0&&fee===paid;
      row.querySelector('.buy-number').textContent=p.buys;
      row.querySelector('[data-buy="-1"]').disabled=p.buys===0;
      row.querySelector('[data-buy="1"]').disabled=p.buys>=book.limit;
      row.querySelector('.fee-total').textContent=calc.entry===null||calc.rebuy===null?'—':money(fee,false);
      const mark=row.querySelector('[data-full]');
      mark.disabled=(!fee&&!paid)||calc.entry===null||calc.rebuy===null;
      mark.setAttribute('aria-pressed',String(isFull));
      mark.title=(isFull?'Снять отметку о взносе':'Отметить полный взнос')+' · '+calc.labels[i];
      mark.setAttribute('aria-label',mark.title);
      markInvalid(row.querySelector('[data-k="paid"]'),paid===null||paid>fee);
    });
    setText('#feeError',calc.pot||calc.entry===null||calc.rebuy===null||calc.collected?calc.inputError:'');
    const closed=read(state,Date.now()).position>=plan.rebuyEnd;
    setText('#rebuyHelp',!book.limit?'Докупы отключены в настройках.':
      'Лимит — '+ru(book.limit,'докуп','докупа','докупов')+' на игрока. '+(closed?'Время докупов истекло. Можно внести пропущенные записи.':'Кнопки + и − меняют число докупов. Галочка отмечает полный взнос.'));
  }
  function drawPrizes(){
    $('#cashModes').querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',String(book.mode===el.dataset.mode)));
    let out='';
    if(book.mode==='places'){
      out='<p class="cash-tip">Выберите призёров и доли банка. Проценты можно изменить. Общая сумма — 100%.</p><div class="cash-presets">';
      A.presets.slice(0,book.players.length).forEach((pct,i)=>{
        const selected=pct.length===book.places.length&&pct.every((v,k)=>Number(book.places[k].pct)===v);
        out+='<button type="button" data-preset="'+i+'" aria-pressed="'+selected+'">'+pct.join(' / ')+'%</button>';
      });
      out+='</div><div class="prize-grid place-grid cash-labels"><span>Место</span><span>Призёр</span><span>Доля, %</span><span>Начисление</span></div>';
      book.places.forEach((t,i)=>{
        const names=calc.labels.map((name,id)=>'<option value="'+id+'"'+(t.id===String(id)?' selected':'')+'>'+esc(name)+'</option>').join('');
        out+='<div class="prize-grid place-grid award-row" data-place="'+i+'"><b class="place-rank">'+(i+1)+'</b>'+
          '<select aria-label="Призёр, место '+(i+1)+'" data-winner="'+i+'"><option value="">Выбрать</option>'+names+'</select>'+
          '<input type="text" inputmode="decimal" maxlength="6" autocomplete="off" data-share="'+i+'" aria-label="Доля места '+(i+1)+'" value="'+esc(t.pct)+'"><strong class="award-value"></strong></div>';
      });
      out+='<div class="edit-place"><button type="button" data-seats="1" '+(book.places.length>=book.players.length?'disabled':'')+'>+ Место</button>'+
        '<button type="button" data-seats="-1" '+(book.places.length===1?'disabled':'')+'>− Место</button></div>';
    }else{
      const chips=book.mode==='chips';
      out+='<p class="cash-tip">'+(chips?'Введите итоговые стеки по номиналу. Вылетевшим можно оставить 0. Банк делится пропорционально фишкам.':'Введите выплату каждому игроку до вычета его взносов. Пустое поле означает нулевое начисление.')+'</p>'+
        '<div class="prize-grid split-grid cash-labels"><span>Игрок</span><span>'+(chips?'Стек':'Начисление')+'</span><span>'+(chips?'Начисление':'Итог')+'</span></div>';
      book.players.forEach((person,i)=>{
        out+='<div class="prize-grid split-grid award-row" data-id="'+i+'"><span>'+esc(calc.labels[i])+'</span>'+
          '<input type="text" data-k="'+book.mode+'" aria-label="'+(chips?'Стек':'Начисление')+' · '+esc(calc.labels[i])+'" autocomplete="off" inputmode="'+(chips?'numeric':'decimal')+'" maxlength="16" value="'+esc(person[book.mode])+'" placeholder="0"><strong class="award-value"></strong></div>';
      });
    }
    $('#prizeEditor').innerHTML=out;
  }
  function updatePrizes(){
    const mode=book.mode,err=calc.inputError||calc.error;
    $('#prizeEditor').querySelectorAll('.award-row').forEach((row,i)=>{
      const cell=row.querySelector('.award-value');
      if(mode==='places'){
        const duplicate=book.places.some((t,k)=>k!==i&&t.id!==''&&t.id===book.places[i].id);
        markInvalid(row.querySelector('select'),duplicate);
        markInvalid(row.querySelector('input'),!calc.weights[i]||calc.weights[i]>10000);
        cell.textContent=calc.shares.length&&!calc.inputError?money(calc.shares[i],false):'—';
      }else{
        markInvalid(row.querySelector('input'),calc.weights[i]===null);
        cell.textContent=calc.valid?(mode==='chips'?money(calc.payout[i],false):signed(calc.net[i])):'—';
      }
    });
    let note='';
    const used=A.sum(calc.weights);
    if(mode==='manual'){
      const delta=calc.pot-used;
      note=delta>0?'Осталось распределить '+money(delta):delta<0?'Сверх банка '+money(-delta):'К распределению '+money(used);
    }else if(mode==='chips'){
      note='Учтено '+num(used)+' из '+num(calc.issued)+' по номиналу.';
      if(used!==calc.issued)note+=' '+(used>calc.issued?'Лишние ':'Не хватает ')+num(Math.abs(used-calc.issued))+'.';
    }else{
      note=calc.shares.length?'Призы рассчитаны от банка '+money(calc.pot)+'.':'';
      $('#prizeEditor').querySelectorAll('[data-preset]').forEach(el=>{
        const preset=A.presets[Number(el.dataset.preset)];
        el.setAttribute('aria-pressed',String(preset.length===calc.weights.length&&preset.every((v,j)=>v*100===calc.weights[j])));
      });
    }
    setText('#prizeBalance',calc.weights.includes(null)?'':note);
    setText('#prizeError',err);
  }
  function transferRow(t,i,paid){
    return '<div class="tx"><span><b>'+esc(describeAccount(t.from))+'</b> <span aria-label="передаёт">→</span> <b>'+esc(describeAccount(t.to))+'</b></span><strong>'+money(t.value)+'</strong>'+
       '<button type="button" '+(paid?'data-undo':'data-settle')+'="'+i+'">'+(paid?'Отменить':'Отметить')+'</button></div>';
  }
  function drawTotals(){
    const err=calc.inputError||calc.error;
    if(err){
      $('#cashResults').innerHTML='<div class="cash-warn">'+esc(err)+'</div>';
      $('#settlement').innerHTML='';
    }else{
      $('#cashResults').innerHTML='<div class="cash-strip"><h3>Итоги · '+esc('очк.')+'</h3><span>'+ru(calc.count,'докуп','докупа','докупов')+'</span></div>'+
        '<div class="final-grid cash-labels"><span>Игрок</span><span>Взносы</span><span>Начисление</span><span>Итог</span></div>'+
        book.players.map((p,i)=>'<div class="final-grid result-line"><span>'+esc(calc.labels[i])+'</span><span>'+money(calc.fees[i],false)+'</span><span>'+
          money(calc.payout[i],false)+'</span><strong class="'+(calc.net[i]<0?'loss':calc.net[i]>0?'profit':'')+'">'+signed(calc.net[i])+'</strong></div>').join('')+
        '<div class="final-grid sum-line"><b>Всего</b><b>'+money(calc.pot,false)+'</b><b>'+money(calc.pot,false)+'</b><b>0</b></div>'+
        '<p class="cash-tip">Итог — начисление за вычетом входа и докупов.</p>';
      const tasks=calc.pending;
      $('#settlement').innerHTML='<h3>'+(tasks.length?'Кто кому передаёт очки':'Всё рассчитано')+'</h3>'+
        (tasks.length?'<p class="cash-tip">Уже внесённые очки учтены. Отмечайте только выполненные переводы.</p>'+
         tasks.map((t,i)=>transferRow(t,i,false)).join(''):'<p class="profit">Оставшихся переводов нет.</p>');
    }
    $('#history').innerHTML=book.transfers.length?'<h3>Проведённые расчёты</h3>'+
      book.transfers.map((t,i)=>transferRow(t,i,true)).join(''):'';
  }
  function refresh(redraw=false){
    calc=A.calculate(book);
    paintStats();
    clearTimeout(copyTimer);
    $('#copyFallback').hidden=true;
    if(tab==='fees'){
      if(redraw)drawFees();
      updateFees();
    }else if(tab==='prizes'){
      if(redraw)drawPrizes();
      updatePrizes();
    }else drawTotals();
    setText('#cashAction',tab==='fees'?'К начислениям':tab==='prizes'?'К итогам':calc.valid?'Скопировать':calc.inputError?'К взносам':'К начислениям');
  }
  function switchTo(which){
    tab=which;
    for(const id of ['fees','prizes','totals'])$('#'+id+'Pane').hidden=which!==id;
    $('.cash-tabs').querySelectorAll('button').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.pane===which)));
    refresh(true);
    $('#cashScroll').scrollTop=0;
  }
  function update(redraw=false){const saved=save();refresh(redraw||!saved)}
  $('#collectAll').onclick=()=>confirm('Все взносы получены?','Для каждого игрока будет отмечено полное внесение очков входа и докупов. Всего в общий резерв поступило '+money(calc.pot)+'.',
    'Отметить',()=>{book.players.forEach((p,i)=>p.paid=A.inputValue(calc.fees[i]));update(true)});
  $('#openCash').onclick=()=>{
    if(mismatch()&&A.pristine(book)){
      book=A.fresh(plan);
    }
    badge();switchTo(tab);
    setText('#cashClock',$('#min').textContent+':'+$('#sec').textContent);
    dlg.showModal();
  };
  $('#cashClose').onclick=()=>dlg.close();
  dlg.addEventListener('input',e=>{
    const el=e.target;
    if(el.tagName!=='INPUT')return;
    const d=el.dataset;
    if(d.price)book[d.price]=el.value;
    else if(d.k)book.players[Number(el.closest('[data-id]').dataset.id)][d.k]=el.value;
    else if(d.share!==undefined)book.places[Number(d.share)].pct=el.value;
    else return;
    update();
  });
  dlg.addEventListener('change',e=>{
    const el=e.target;
    if(el.dataset.winner!==undefined)book.places[Number(el.dataset.winner)].id=el.value;
    else return;
    update();
  });
  dlg.addEventListener('click',e=>{
    if(e.target===dlg){
      const r=dlg.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();
      return;
    }
    const btn=e.target.closest('button');
    if(!btn||btn.disabled)return;
    const d=btn.dataset;
    if(d.pane){switchTo(d.pane);return}
    if(d.buy||d.full){
      const row=btn.closest('[data-id]'),i=Number(row.dataset.id),p=book.players[i];
      if(d.buy)p.buys=Math.max(0,Math.min(book.limit,p.buys+Number(d.buy)));
      else{
        p.paid=calc.paid[i]===calc.fees[i]?'':A.inputValue(calc.fees[i]);
        row.querySelector('[data-k="paid"]').value=p.paid;
      }
      update();return;
    }
    if(d.mode)book.mode=d.mode;
    else if(d.preset!==undefined){
      book.places=A.presets[Number(d.preset)].map((pct,i)=>({id:book.places[i]?.id||'',pct:String(pct)}));
    }else if(d.seats){
      if(d.seats==='1'&&book.places.length<book.players.length)book.places.push({id:'',pct:''});
      else if(d.seats==='-1'&&book.places.length>1)book.places.pop();
    }else if(d.settle!==undefined){
      const t=calc.pending[Number(d.settle)];
      if(!t)return;
      book.transfers.push(t);
    }else if(d.undo!==undefined)book.transfers.splice(Number(d.undo),1);
    else return;
    update(true);
  });
  function report(){
    const out=['Покер · Итоги игры','Призовой банк — '+money(calc.pot),'Собрано до расчёта — '+money(calc.collected),
      'Вход — '+money(calc.entry)+(book.limit?' · докуп — '+money(calc.rebuy):''),''];
    book.players.forEach((p,i)=>{
      out.push(calc.labels[i]+' · докупов '+p.buys+' · взносы '+money(calc.fees[i],false)+' · внесено '+money(calc.paid[i],false)+
        ' · начисление '+money(calc.payout[i],false)+' · итог '+signed(calc.net[i])+' '+'очк.');
    });
    const line=t=>describeAccount(t.from)+' → '+describeAccount(t.to)+' · '+money(t.value);
    out.push('',calc.pending.length?'Кто кому передаёт очки':'Все расчёты закрыты',...calc.pending.map(line));
    if(book.transfers.length)out.push('','Уже передано',...book.transfers.map(line));
    return out.join('\n');
  }
  $('#cashFile').onclick=()=>{
    if(!calc.valid)return;
    const file=new Blob(['\ufeff',report()],{type:'text/plain;charset=utf-8'});
    const link=document.createElement('a'),url=URL.createObjectURL(file);
    link.href=url;link.download='poker-results-'+new Date().toISOString().slice(0,10)+'.txt';
    dlg.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  };
  $('#cashAction').onclick=async()=>{
    if(tab!=='totals'){switchTo(tab==='fees'?'prizes':'totals');return}
    if(!calc.valid){switchTo(calc.inputError?'fees':'prizes');return}
    const str=report();
    try{
      await navigator.clipboard.writeText(str);
      setText('#cashAction','Скопировано');
      clearTimeout(copyTimer);
      copyTimer=setTimeout(()=>{if(tab==='totals')setText('#cashAction','Скопировать')},1800);
    }catch{
      $('#copyFallback').hidden=false;const field=$('#cashText');
      field.value=str;field.focus();field.select();field.scrollIntoView({block:'nearest'});
    }
  };
  window.addEventListener('storage',event=>{
    if(event.key===storageKey||event.key===null){
      try{
        const raw=localStorage.getItem(storageKey);
        if(raw===lastRaw)return;
        loadBook(raw);badge();
        if(dlg.open){if(confirmBox.open)confirmBox.close();refresh(true)}
      }catch{storageError()}
    }else if(event.key===key&&dlg.open)syncMessage();
  });
})();
