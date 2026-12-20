'use strict';

function bindFormats(apply) {
  const selector = document.querySelector('#format');
  const rules = document.querySelector('#formatRules');
  const english = document.documentElement.lang === 'en';
  const formats = [
    {
      title: ['Свой турнир', 'Custom tournament'],
      rules: ['Выберите длительность, число игроков, докупы и блайнды.', 'Choose your duration, players, rebuys and blinds.'],
    },
    {
      title: ['Блиц · фризаут', 'Turbo freezeout'],
      rules: ['60 минут, уровни по 5 минут, без докупов. Потеряли стек — выбыли.', '60 minutes, 5-minute levels, no rebuys. Lose your stack and you are out.'],
      settings: { minutes: 60, level: 5, pause: 0, rebuys: 0, cutoff: 0 },
    },
    {
      title: ['Второй шанс', 'Second chance'],
      rules: ['120 минут, один возврат после потери стека до конца 4-го уровня.', '120 minutes, one rebuy after losing your stack until the end of level 4.'],
      settings: { minutes: 120, level: 10, pause: 10, rebuys: 1, cutoff: 4 },
    },
    {
      title: ['Дуэль · heads-up', 'Heads-up duel'],
      rules: ['Два игрока, 40 минут, уровни по 5 минут, без докупов.', 'Two players, 40 minutes, 5-minute levels, no rebuys.'],
      settings: { players: 2, minutes: 40, level: 5, pause: 0, rebuys: 0, cutoff: 0 },
    },
    {
      title: ['Два возврата', 'Double chance'],
      rules: ['180 минут, два возврата после потери стека до конца 4-го уровня.', '180 minutes, two rebuys after losing your stack until the end of level 4.'],
      settings: { minutes: 180, level: 15, pause: 15, rebuys: 2, cutoff: 4 },
    },
    {
      title: ['Длинная игра', 'Long session'],
      rules: ['180 минут, размеренные 20-минутные уровни, перерыв после 4-го уровня. Без докупов.', '180 minutes, relaxed 20-minute levels, a break after level 4. No rebuys.'],
      settings: { minutes: 180, level: 20, pause: 20, rebuys: 0, cutoff: 4 },
    },
  ];
  const language = english ? 1 : 0;
  formats.forEach((format, index) => selector.add(new Option(format.title[language], String(index))));
  function select(index) {
    selector.value = String(index);
    rules.textContent = formats[index].rules[language];
  }
  function reset() {
    select(0);
  }
  function match(config) {
    const index = formats.findIndex(format => format.settings &&
      Object.entries(format.settings).every(([key, value]) => config[key] === value));
    select(Math.max(0, index));
  }
  selector.addEventListener('change', () => {
    const format = formats[Number(selector.value)];
    rules.textContent = format.rules[language];
    if (format.settings) {
      apply(format.settings);
    }
  });
  reset();
  return { reset, match };
}
