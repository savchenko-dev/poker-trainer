'use strict';
const Planner=(()=>{
  const defaults=()=>({
    players:7,minutes:240,level:15,pause:15,rebuys:1,cutoff:0,target:0,small:0,
    chips:[[5,70,'#b5463d'],[25,70,'#008464'],[100,49,'#375681'],[500,70,'#6854a7']]
      .map(([value,count,color])=>({value,count,color,code:''}))
  });
  const sum=a=>a.reduce((x,y)=>x+y,0);
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  function check(condition,message){if(!condition)throw new Error(message)}
  function integer(n,min,max,name){
    check(Number.isSafeInteger(n)&&n>=min&&n<=max,name+' — целое число от '+min+' до '+max+'.');
  }
  const nice=[1,1.2,1.5,2,2.5,3,4,5,6,7.5,8,10];
  function nearest(x,unit){
    const k=10**Math.floor(Math.log10(Math.max(1,x)));
    const a=nice.map(n=>Math.max(unit,Math.round(n*k/unit)*unit));
    return a.reduce((best,n)=>Math.abs(n-x)<Math.abs(best-x)?n:best);
  }

  // A player and all their rebuys share one inventory budget. Backtrack from
  // large chips, bounding each branch by the value and gcd of smaller chips.
  function allocate(c,stock){
    const r=c.rebuys, p=c.players;
    const chips=stock.filter(x=>x.count>=p);
    check(chips.length,'Ни одного номинала не хватает на всех. Увеличьте количество фишек или уменьшите число игроков.');
    const d=chips.map(x=>x.value),cap=chips.map(x=>Math.floor(x.count/p)),n=chips.length;
    const prefix=[0],preferred=[0],divisor=[0];
    for(let i=0;i<n;i++){
      prefix.push(prefix[i]+cap[i]*d[i]);
      preferred.push(preferred[i]+Math.min(cap[i],[10,10,7,4,3][i]||2)*d[i]);
      divisor.push(gcd(divisor[i],d[i]));
    }
    const upper=Math.floor(prefix[n]/(r+1));
    check(upper>=d[0], 'Не хватает фишек на стеки и докупы. Уменьшите число докупов или добавьте фишки.');
    if(c.target)check(c.target<=upper,'На каждого с учётом резерва приходится не более '+upper+'. Уменьшите стек, число докупов или выберите автоматический расчёт.');
    function exact(goal,minSmall){
      const start=Array(n).fill(0),buy=Array(n).fill(0),seen=new Set();
      let budget=c.target?120000:7000;
      function find(i,s,b){
        if(--budget<0||s+r*b>prefix[i+1]||s%divisor[i+1]||b%divisor[i+1])return false;
        if(!i){
          start[0]=s/d[0];buy[0]=b/d[0];
          return start[0]>=minSmall && start[0]+r*buy[0]<=cap[0];
        }
        const id=i+','+s+','+b;
        if(seen.has(id))return false;
        seen.add(id);
        const v=d[i];
        const hi=r?Math.min(Math.floor(cap[i]/r),Math.floor(b/v)):0;
        const lo=r?Math.max(0,Math.ceil((b-prefix[i])/v)):0;
        for(let y=hi;y>=lo&&--budget>0;y--){
          const left=b-y*v;
          if(left%divisor[i])continue;
          const max=Math.min(cap[i]-r*y,Math.floor((s-d[0]*minSmall)/v));
          const min=Math.max(0,Math.ceil((s+r*left-prefix[i])/v));
          if(max<min)continue;
          const pivot=Math.min(max,Math.max(min,Math.round((s-preferred[i])/v)));
          for(let k=0;k<=2*(max-min)&&--budget>0;k++){
            const x=pivot+(k%2?(k+1)/2:-k/2);
            if(x<min||x>max)continue;
            if(find(i-1,s-x*v,left)){start[i]=x;buy[i]=y;return true}
          }
        }
        return false;
      }
      if(find(n-1,goal,r?goal:0))return {start,buy,goal};
    }
    const candidates=new Set();
    if(c.target)candidates.add(c.target);
    else {
      // Round totals first, plus guaranteed splits for sparse or unusual sets.
      const ceiling=Math.min(upper,Math.max(2000*d[0],d.find((v,i)=>cap[i]>r)||0));
      for(let power=10**Math.floor(Math.log10(ceiling));power>=1;power/=10){
        for(const m of nice){
          const value=Math.round(power*m);
          if(value<=ceiling&&value>=d[0]&&value>=ceiling/80)candidates.add(value);
        }
      }
      candidates.add(ceiling);candidates.add(upper);
      const limit=cap.map(x=>Math.floor(x/(r+1)));
      for(let j=0;j<n;j++){
        if(limit[j])candidates.add(Math.min(limit[j],24)*d[j]);
        for(const count of [5,10]){
          candidates.add(sum(d.slice(0,j+1).map((v,k)=>v*Math.min(limit[k],count))));
        }
      }
      for(let i=0;i<n;i++)if(cap[i])candidates.add(d[i]);
    }
    let best=null,score=-Infinity;
    for(const goal of [...candidates].filter(x=>x>0&&x<=upper).sort((a,b)=>b-a)){
      if(goal%divisor[n])continue;
      let sol=exact(goal,Math.min(cap[0],6))||exact(goal,1)||exact(goal,0);
      if(!sol)continue;
      const first=sol.start.findIndex(n=>n>0),unit=d[first],pieces=sum(sol.start);
      if(c.small&&c.small%unit)continue;
      const depth=goal/(2*(c.small||unit));
      const roundness=nearest(goal,1)===goal?1:0;
      const rank=4*Math.log(Math.min(goal,2000*d[0]))+roundness*3.4
        -Math.max(0,16-pieces)*.85-Math.max(0,pieces-36)*.65
        -Math.max(0,6-sol.start[first])*1.8-first*4
        -Math.max(0,Math.log(60/depth))*5-Math.max(0,sum(sol.buy)-12)*.32;
      if(rank>score){score=rank;best={...sol,unit,pieces}}
    }
    check(best,c.small?'Не удалось собрать стеки под эти блайнды. Оставьте малый блайнд пустым или проверьте номиналы.':
      c.target?'Не получилось собрать такой стек с заданным резервом. Оставьте стек пустым для автоподбора.':
      'Не получилось раздать равные стеки с таким резервом. Сократите докупы или добавьте фишки.');
    const inventory=stock.map(ch=>{
      const j=chips.indexOf(ch),start=best.start[j]||0,buy=best.buy[j]||0;
      const dealt=start*p,reserve=buy*r*p;
      return {...ch,start,buy,dealt,reserve,rest:ch.count-dealt-reserve};
    });
    return {stack:best.goal,unit:best.unit,pieces:best.pieces,buyPieces:sum(best.buy),inventory};
  }
  function build(input){
    const c={...input};
    integer(c.players,2,100,'Количество игроков');
    integer(c.minutes,20,1440,'Длительность в минутах');
    integer(c.level,5,60,'Длительность уровня');
    integer(c.pause,0,60,'Перерыв в минутах');
    integer(c.rebuys,0,3,'Докупы на игрока');
    integer(c.target,0,1000000000,'Стартовый стек');
    integer(c.small,0,10000000,'Малый блайнд');
    check(Array.isArray(c.chips)&&c.chips.length&&c.chips.length<=20,'Укажите от 1 до 20 номиналов.');
    const seen=new Set();
    c.chips=c.chips.map(ch=>{
      integer(ch.value,1,1000000,'Номинал фишки');
      integer(ch.count,0,100000,'Число фишек');
      check(!seen.has(ch.value),'Номинал '+ch.value+' повторяется. Сложите количество в одной строке.');
      seen.add(ch.value);
      return {value:ch.value,count:ch.count,color:/^#[0-9a-f]{6}$/i.test(ch.color)?ch.color:'#347659',
        code:typeof ch.code==='string'?ch.code.trim().slice(0,16):''};
    }).sort((a,b)=>a.value-b.value);
    const play=c.minutes-c.pause;
    check(play>=c.level*2,'Нужно время хотя бы на два полных уровня. Уменьшите перерыв или длину уровня.');
    const levels=Math.round(play/c.level);
    const cutoff=c.cutoff||Math.max(1,Math.round(levels*.4));
    integer(cutoff,1,levels-1,'Уровень перед перерывом или закрытием докупов');
    const distribution=allocate(c,c.chips);
    const {stack,unit,inventory,pieces}=distribution;
    const warnings=[];
    const first=c.small||nearest(stack/300,unit);
    check(2*first<stack,'Большой блайнд достигает размера стека. Добавьте мелкие фишки или уменьшите блайнды.');
    const depth=stack/(2*first);
    if(depth<30)warnings.push('На старте меньше 30 ББ. Для более глубокой игры добавьте мелкие фишки.');
    if(pieces<10||inventory.find(x=>x.start).start<4)warnings.push('Мало мелких фишек. Для ставок может понадобиться размен.');
    if(pieces>60)warnings.push('В каждом стеке больше 60 фишек. Можно выбрать меньший стек вручную.');
    const target=nearest(stack*c.players*(1+c.rebuys/2)/30,unit);
    const endSmall=Math.max(target,first+(levels-1)*unit);
    if(endSmall>target*1.6)warnings.push('Для такого набора много уровней. Увеличьте их длительность, чтобы замедлить рост блайндов.');
    if(Math.pow(endSmall/first,1/(levels-1))>2)warnings.push('Блайнды растут быстро. Попробуйте более короткие уровни.');
    // Keep the original 4-hour blind structure when the stack and field match it.
    const classic=levels===15&&first===10&&stack===3000&&c.players===7&&c.rebuys===1&&5%unit===0;
    const base=[10,15,20,30,40,50,75,100,150,200,300,400,600,800,1000,1500,2000];
    const rounds=[];
    let elapsed=0,previous=0;
    function add(number,minutes,small){
      const offset=elapsed,length=minutes*60000;
      elapsed+=length;
      rounds.push({number,small,big:small*2,offset,length,end:elapsed,extra:number>levels});
    }
    for(let k=0;k<levels;k++){
      const raw=first*Math.pow(endSmall/first,k/(levels-1));
      const sb=classic?base[k]:k===0?first:Math.max(previous+unit,Math.min(endSmall-(levels-1-k)*unit,nearest(raw,unit)));
      add(k+1,k===levels-1?play-(levels-1)*c.level:c.level,sb);
      previous=sb;
      if(c.pause&&k+1===cutoff)add(0,c.pause,null);
    }
    const planned=elapsed,breakAt=c.pause?cutoff*c.level*60000:null;
    for(let j=0;j<2;j++){
      previous=classic?base[15+j]:Math.max(previous+unit,nearest(previous*(j?4/3:1.5),unit));
      add(levels+1+j,10,previous);
    }
    const total=elapsed;
    function read(state,now){
      const position=Math.min(total,state.position+(state.anchor===null?0:Math.max(0,now-state.anchor)));
      const finished=position>=total;
      const idx=finished?rounds.length-1:rounds.findIndex(r=>position<r.end);
      const round=rounds[idx];
      return {position,idx,round,next:rounds[idx+1],running:!finished&&state.anchor!==null,left:round.end-position,finished};
    }
    function move(position,running,now){
      return {position:Math.max(0,Math.min(total,position)),anchor:running&&position<total?now:null};
    }
    return {config:c,...distribution,depth,levels,cutoff,warnings,rounds,planned,breakAt,rebuyEnd:cutoff*c.level*60000,total,read,move};
  }
  return {defaults,build};
})();
const tournament=Planner.build(Planner.defaults());
if(typeof module!=='undefined')module.exports={...tournament,Planner};
