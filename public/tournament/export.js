'use strict';
// A self-contained, printable PDF with selectable Cyrillic text. All objects
// are assembled as byte strings. User-entered labels are encoded as glyph IDs.
function tournamentPDF(p){
  const objects=['',''],add=value=>objects.push(value);
  function stream(s,attrs=''){return add('<< /Length '+s.length+' '+attrs+' >>\nstream\n'+s+'\nendstream')}
  const hex=n=>n.toString(16).padStart(4,'0');
  const refs=printFonts.map((font,i)=>{
    const name=i?'Inter-Bold':'Inter-Regular';
    const ttf=atob(font.bytes);
    const file=stream(ttf,'/Length1 '+ttf.length);
    const desc=add('<< /Type /FontDescriptor /FontName /'+name+' /Flags 32 /FontBBox [-760 -350 2500 1150] /ItalicAngle 0 /Ascent 970 /Descent -242 /CapHeight 730 /StemV 90 /FontFile2 '+file+' 0 R >>');
    const cid=add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /'+name+' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor '+desc+' 0 R /CIDToGIDMap /Identity /W [0 ['+font.widths.join(' ')+']] >>');
    const map=new Map();
    for(const [code,id] of Object.entries(font.glyphs))if(!map.has(id))map.set(id,Number(code));
    const lines=[...map].map(([id,code])=>'<'+hex(id)+'> <'+hex(code)+'>');
    let toUnicode='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    while(lines.length){const segment=lines.splice(0,90);toUnicode+=segment.length+' beginbfchar\n'+segment.join('\n')+'\nendbfchar\n'}
    const unicode=stream(toUnicode+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend');
    return add('<< /Type /Font /Subtype /Type0 /Encoding /Identity-H /BaseFont /'+name+' /DescendantFonts ['+cid+' 0 R] /ToUnicode '+unicode+' 0 R >>');
  });
  const ink='#142f2c',accent='#00634f',muted='#43615d',tint='#e2f3eb',grey='#f1f6f4',white='#ffffff';
  const rgb=color=>color.slice(1).match(/../g).map(t=>(parseInt(t,16)/255).toFixed(4)).join(' ');
  const glyphs=(v,w)=>Array.from(String(v).replace(/\u202f/g,' '),c=>printFonts[w].glyphs[c.codePointAt(0)]||printFonts[w].glyphs[63]);
  const width=(ids,w,size)=>ids.reduce((s,k)=>s+printFonts[w].widths[k],0)*size/1000;
  let buffer='',y=0;
  const pages=[];
  function label(x,top,s,size=10,w=0,color=ink,center=false,max=530){
    const ids=glyphs(s,w),sz=Math.min(size,max*size/(width(ids,w,size)||1));
    if(center)x-=width(ids,w,sz)/2;
    buffer+=rgb(color)+' rg BT /F'+w+' '+sz.toFixed(3)+' Tf '+x.toFixed(2)+' '+(842-top).toFixed(1)+' Td <'+ids.map(hex).join('')+'> Tj ET\n';
  }
  function rect(x,top,width,height,col){buffer+=rgb(col)+' rg '+x+' '+(842-top-height)+' '+width+' '+height+' re f\n'}
  function page(){
    if(buffer)pages.push(buffer);
    buffer='';
    label(32,34,'БЕЗЛИМИТНЫЙ ТЕХАССКИЙ ХОЛДЕМ    /    БЕЗ АНТЕ',9,1,accent);
    label(32,65,'Турнир · '+peopleText(p.config.players),22,1);
    label(496,63,elapsedText(p.config.minutes),17,1,accent,true,125);
    rect(32,79,531,1.5,accent);y=92;
  }
  function paragraph(s){
    if(!s)return;
    let line='';
    for(const word of s.split(' ')){
      const test=line?line+' '+word:word;
      if(width(glyphs(test,0),0,10)>525&&line){label(32,y+10,line);y+=14;line=word}else line=test;
    }
    label(32,y+10,line);y+=16;
  }
  const columns=[109,219,278,338,398,463,530],sizes=[135,58,50,54,54,60,56];
  function band(labels,centers,widths){
    rect(32,y,531,20,accent);
    labels.forEach((name,i)=>label(centers[i],y+13.7,name,9,1,white,true,widths[i]));
    y+=20;
  }
  function inventoryHead(){
    label(32,y+14,c.rebuys?'Фишки на стек и на один докуп':'Распределение фишек',13,1);y+=23;
    band(['Код и номинал','В наборе','Стек','На стол','Докуп','Резерв','Остаток'],columns,sizes);
  }
  const info=describePlan(p),c=p.config;
  page();
  ['Стек на игрока','Первые блайнды','Докуп','Уровень'].forEach((a,i)=>{
    const x=[32,183,330,475][i];
    label(x,y+9,a,9,0,muted);
    label(x,y+29,[num(p.stack),fmtPair(p.rounds[0]),c.rebuys?num(p.stack):'Нет',c.level+' мин'][i],14,1,ink,false,i===3?87:136);
  });
  y+=41;
  paragraph(info.rule+' '+info.pause);
  paragraph(info.pool+' '+info.timing);
  y+=6;
  inventoryHead();
  p.inventory.forEach((ch,j)=>{
    if(y>773){page();inventoryHead()}
    if(j%2===0)rect(32,y,531,19,grey);
    rect(39,y+4,11,11,'#a6b9b7');rect(40,y+5,9,9,ch.color);
    label(56,y+13,(ch.code?ch.code+'  /  ':'')+num(ch.value),10,1,ink,false,130);
    [ch.count,ch.start,ch.dealt,ch.buy,ch.reserve,ch.rest].forEach((v,k)=>label(columns[k+1],y+13,num(v),10,k===1?1:0,ink,true,sizes[k+1]));
    y+=19;
  });
  y+=7;
  paragraph('На игрока — '+piecesText(p.pieces)+' ('+depthText(p.depth)+'). На стол — '+piecesText(c.players*p.pieces)+'. '+(c.rebuys?'В резерве '+ru(c.players*c.rebuys,'докуп','докупа','докупов')+'. На один докуп — '+piecesText(p.buyPieces)+'.':''));
  paragraph('Новые блайнды действуют со следующей раздачи. Запасные уровни отмечены звёздочкой.');
  y+=6;
  const scheduleHead=()=>{
    label(32,y+14,'Расписание блайндов',13,1);y+=23;
    band(['Уровень','Время от старта','Малый блайнд','Большой блайнд'],[78,198,346,490],[76,139,131,131]);
  };
  if(y>691)page();
  scheduleHead();
  p.rounds.forEach((r,i)=>{
    if(y>779){page();scheduleHead()}
    if(!r.number||i%2===0)rect(32,y,531,19,r.number?grey:tint);
    const color=r.number?ink:accent;
    label(78,y+13,r.number?String(r.number)+(r.extra?' *':''):'Пауза',10,1,color,true);
    label(198,y+13,stamps(r.offset)+' – '+stamps(r.end),10,0,color,true);
    if(r.number){
      label(346,y+13,num(r.small),10,1,color,true,129);label(490,y+13,num(r.big),10,1,color,true,129);
    }else label(416,y+13,c.pause+' мин'+(c.rebuys?' · конец докупов':''),10,1,color,true);
    y+=19;
  });
  pages.push(buffer);
  const ids=pages.map((body,j)=>{
    buffer=body;rect(32,805,531,1,'#d5e5df');
    label(32,820,'Покерный таймер',9,1,accent);
    label(539,820,(j+1)+' / '+pages.length,9,0,muted,true);
    const content=stream(buffer);
    return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F0 '+refs[0]+' 0 R /F1 '+refs[1]+' 0 R >> >> /Contents '+content+' 0 R >>');
  });
  objects[0]='<< /Type /Catalog /Pages 2 0 R >>';
  objects[1]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(n=>n+' 0 R').join(' ')+'] >>';
  let file='%PDF-1.4\n%\xe2\xe3\xcf\xd3\n',xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  objects.forEach((obj,j)=>{xref+=String(file.length).padStart(10,'0')+' 00000 n \n';file+=(j+1)+' 0 obj\n'+obj+'\nendobj\n'});
  file+=xref+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+file.length+'\n%%EOF\n';
  return Uint8Array.from(file,c=>c.charCodeAt(0));
}
function downloadPlan(p){
  const uri=URL.createObjectURL(new Blob([tournamentPDF(p)],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=uri;link.download='poker-'+p.config.players+'p-'+p.config.minutes+'min.pdf';
  document.getElementById('guide').appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(uri),60000);
}
