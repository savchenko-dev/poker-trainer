from hashlib import sha256
from pathlib import Path
import re
import sys
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
output = root / 'public/tournament'
archive_path = Path(sys.argv[1])
if sha256(archive_path.read_bytes()).hexdigest() != "19576bf426bc1abecf47c166624c74c1e0f944a76063a2689e64424d92847c82":
    raise SystemExit("Unexpected poker timer archive")
archive = ZipFile(archive_path)
translations = dict(
    line.split('|', 1)
    for line in (root / 'scripts/tournament-en.txt').read_text().splitlines()
    if line
)
assets = ['400Regular.woff', '700Bold.woff', 'OFL.txt', 'mark.svg', 'mobile.webp', 'table.webp']
output.mkdir(parents=True, exist_ok=True)
for asset in assets:
    data = archive.read('source/' + asset)
    if asset == 'OFL.txt':
        data = ("\n".join(line.rstrip() for line in data.decode().splitlines()) + "\n").encode()
    (output / asset).write_bytes(data)

source_files = ['index.html', 'clock.js', 'settings.js', 'print-fonts.js', 'export.js',
                'ledger.js', 'app.js', 'cash.js', 'style.css', 'cash.css']
for lang in ['ru', 'en']:
    destination = output if lang == 'ru' else output / 'en'
    destination.mkdir(exist_ok=True)
    for filename in source_files:
        if lang == 'en' and filename in ['style.css', 'cash.css', 'print-fonts.js']:
            continue
        content = archive.read('source/' + filename).decode()
        if filename == 'index.html':
            content = content.replace('<meta charset="utf-8">', '''<meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'">''')
            content = content.replace('<link rel="stylesheet" href="cash.css">', '<link rel="stylesheet" href="cash.css">\n  <link rel="stylesheet" href="/tournament/integration.css">')
            content = content.replace('<header>', '<nav class="trainer-nav"><a href="/">← Тренажёр</a><button type="button" id="formatShortcut">Форматы игры</button><a href="/tournament/en/index.html" lang="en">English</a></nav>\n    <header>')
            content = re.sub(r'<label>Валюта.*?</label>', '', content)
            content = content.replace('Банк сохраняется в этом браузере. Сброс таймера не удаляет записи.', 'Банк сохраняется в этом браузере. Редактируйте его только в одной вкладке. Сброс таймера не удаляет записи.')
            content = content.replace('<div class="cash-fields">', '<p class="points-note">Только игровые очки</p>\n        <div class="cash-fields">')
            content = content.replace('Отметки служат только для учёта. Страница не переводит деньги.', 'Все расчёты ведутся в игровых очках.')
            content = content.replace('<section class="inputs">', '''<section class="inputs">
          <div class="format-picker">
            <label for="format">Формат турнира</label>
            <select id="format"></select>
            <p id="formatRules" class="hint"></p>
          </div>''')
            content = content.replace('<script src="settings.js">', '<script src="/tournament/formats.js"></script>\n  <script src="settings.js">')
        if filename == 'settings.js':
            content = content.replace("  $('#example').onclick=()=>fill(Planner.defaults());", """  const formatPicker=bindFormats(settings => fill({
    players:Number($('#people').value),chips:editing,target:0,small:0,...settings
  }));
  $('#formatShortcut').onclick=$('#settings').onclick;
  $('#example').onclick=()=>{formatPicker.reset();fill(Planner.defaults())};""")
            content = content.replace("    recalculate();\n  });\n  form.addEventListener('submit'", "    if(e.target.id!=='format')recalculate();\n  });\n  form.addEventListener('submit'")
            content = content.replace("      preview(proposal);", "      formatPicker.match(proposal.config);\n      preview(proposal);")
            content = content.replace("const style='--chip:'+ch.color+';color:'+inkFor(ch.color);", "const style=ch.color;")
            content = content.replace("style=\"'+style+'\"", "data-chip-color=\"'+style+'\"")
            content = content.replace("function renderGuide(){", """function paintChips(container){
  container.querySelectorAll('[data-chip-color]').forEach(chip=>{
    chip.style.setProperty('--chip',chip.dataset.chipColor);
    chip.style.color=inkFor(chip.dataset.chipColor);
  });
}
function renderGuide(){""")
            content = content.replace("  setText('#buyRules'", "  paintChips($('#guide'));\n  setText('#buyRules'")
            content = content.replace("  }\n  function recalculate(){", "    paintChips($('#preview'));\n  }\n  function recalculate(){")
        if filename == 'ledger.js':
            content = re.sub(r'  const currencies=.*?;\n', '', content)
            content = content.replace('currency:prior?.currency||currencies[0],', '')
            content = content.replace('places:presets[Math.min(players-1,2)]', 'places:presets[players===2?0:Math.min(players-1,2)]')
            content = content.replace('!currencies.includes(b.currency)||', '')
            content = content.replace("rebuy=b.rebuy.trim()===''?entry:amount(b.rebuy)", "rebuy=b.limit?(b.rebuy.trim()===''?entry:amount(b.rebuy)):0")
            content = content.replace("  function amount(value){", """  function pristine(b){
    const original=fresh({config:{players:b.players.length,rebuys:b.limit},stack:b.stack});
    return JSON.stringify(b)===JSON.stringify(original);
  }
  function amount(value){""")
            content = content.replace('return {fresh,presets,currencies,', 'return {fresh,pristine,presets,currencies,')
            content = content.replace('    return b;', '    delete b.currency;\n    return b;').replace('presets,currencies,','presets,')
        if filename == 'cash.js':
            content = content.replace("book.currency", "'очк.'")
            content = content.replace("confirmAction=null,copyTimer;", "confirmAction=null,copyTimer,lastRaw;")
            content = content.replace("  function save(){", """  function loadBook(raw){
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
  function save(){""")
            content = content.replace("    try{localStorage.setItem(storageKey,JSON.stringify(book))}catch{storageError()}", """    try{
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
    }catch{storageError();return true}""")
            content = content.replace("    const raw=localStorage.getItem(storageKey);\n    if(raw)book=A.restore(raw)||book;", "    loadBook(localStorage.getItem(storageKey));")
            content = content.replace("function update(redraw=false){save();refresh(redraw)}", "function update(redraw=false){const saved=save();refresh(redraw||!saved)}")
            content = content.replace("if(event.key===storageKey){", "if(event.key===storageKey||event.key===null){")
            content = content.replace("        const other=A.restore(event.newValue);\n        if(other){book=other;badge();if(dlg.open){if(confirmBox.open)confirmBox.close();refresh(true)}}", """        const raw=localStorage.getItem(storageKey);
        if(raw===lastRaw)return;
        loadBook(raw);badge();
        if(dlg.open){if(confirmBox.open)confirmBox.close();refresh(true)}""")
            content = content.replace("mismatch()&&!book.entry&&!book.transfers.length&&!book.players.some(p=>p.name||p.paid||p.buys||p.manual||p.chips)", "mismatch()&&A.pristine(book)")
            content = re.sub(r"    \$\('#cashUnit'\).*?;\n", '', content)
            content = re.sub(r"    if\(el.id==='cashUnit'\).*?;\n    else if", '    if', content)
            content = content.replace('имена, тарифы и валюта', 'имена и размеры взносов')
        if filename == 'app.js':
            content = content.replace("  if(e.repeat){", "  if(e.code==='Space'&&e.target.closest?.('button,a,input,select,textarea,[contenteditable]'))return;\n  if(e.repeat){")
        if filename in ['cash.js','app.js']:
            content = content.replace('poker-live-bank-v1','poker-trainer-tournament-points-v1').replace('poker-live-clock-v1','poker-trainer-tournament-clock-v1')
        if filename != 'print-fonts.js':
            for old, new in [
                ('Уже внесённые деньги учтены.', 'Уже внесённые очки учтены.'),
                ('Кто кому платит', 'Кто кому передаёт очки'),
                ('стоимость входа', 'количество очков за вход'),
                ('полная оплата', 'полное внесение очков'),
                ('полную оплату', 'полный взнос'),
                ('об оплате', 'о взносе'),
                ('К кэшауту', 'К начислениям'),
                ('нулевой кэшаут', 'нулевое начисление'),
                ('кэшаутов', 'начислений'),
                ('Кэшаут', 'Начисление'), ('кэшаут', 'начисление'),
                ('будет отмечена полное внесение', 'будет отмечено полное внесение'),
                ('Банк очков сохранятся', 'Банк очков сохранится'),
                ('Банк и выплаты сохранятся', 'Банк очков сохранится'),
                ('Касса', 'Общий резерв'), ('кассу', 'общий резерв'),
                ('кассе', 'общем резерве'), ('кассы', 'резерва'),
                ('Банк и выплаты', 'Банк очков'),
            ]:
                content = content.replace(old, new)
        if lang == 'en':
            if filename == 'index.html':
                content = content.replace('lang="ru"', 'lang="en"').replace('<a href="/tournament/en/index.html" lang="en">English</a>', '<a href="/tournament/index.html" lang="ru">Русский</a>')
                for asset in assets + ['style.css', 'cash.css', 'print-fonts.js']:
                    content = content.replace('href="'+asset, 'href="../'+asset).replace('src="'+asset, 'src="../'+asset)
            if filename != 'print-fonts.js':
                def translate(match):
                    original = match.group()
                    key = original.rstrip()
                    translated = key if key == 'Русский' else translations[key]
                    return translated + original[len(key):]
                content = re.sub(r"[А-Яа-яЁё][А-Яа-яЁё0-9 ,.;:?!–—«»%·×+№/()\-]*", translate, content)
                content = content.replace("ru-RU", "en-US")
                if filename == 'settings.js':
                    content = content.replace('tail>=11&&tail<=14?many:digit===1?one:digit>=2&&digit<=4?few:many','n===1?one:many')
                    content = content.replace('  const digit=n%10,tail=n%100;\n','')
                if filename == 'ledger.js':
                    content = content.replace("labels[k]+'»", "labels[k]+'”")
                if filename in ['cash.js','ledger.js']:
                    content = content.replace("?','+String(n%100)", "?'.'+String(n%100)")
                    content = content.replace("?','+pad(Math.abs(n)%100)", "?'.'+pad(Math.abs(n)%100)")
        (destination / filename).write_text("\n".join(line.rstrip() for line in content.splitlines()) + "\n")
