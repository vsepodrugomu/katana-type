"use strict";

// Each entry gives the lead-in, noun forms and a plausible inclusive range.
// Russian forms follow 1, 2 and 5. English forms follow 1 and 2.
const NumberPhrases = (() => {
  const bank = {
    ru: {
      basic: [
        ["до старта","минута минуты минут",1,59],
        ["в коробке","карандаш карандаша карандашей",1,48],
        ["на столе","яблоко яблока яблок",1,12],
        ["в книге","страница страницы страниц",24,1200],
        ["в саду","дерево дерева деревьев",1,95],
        ["в классе","ученик ученика учеников",1,35],
        ["за окном","градус градуса градусов",1,35],
        ["до конца урока","минута минуты минут",1,45],
        ["в магазине","покупатель покупателя покупателей",1,85],
        ["в корзине","груша груши груш",1,24],
        ["в поезде","вагон вагона вагонов",3,24],
        ["до отпуска","день дня дней",1,120],
        ["на часах","час часа часов",1,12],
        ["в зале","место места мест",10,3500],
        ["в вазе","роза розы роз",1,25],
        ["у нас","кот кота котов",1,5],
        ["до дома","км",1,65],
        ["мне уже","год года лет",5,99],
        ["в лесу","дуб дуба дубов",1,99],
        ["на дне","рак рака раков",1,8],
        ["в баке","л",1,75],
        ["билет стоит","рубль рубля рублей",50,4500],
        ["такси будет через","минуту минуты минут",1,30],
        ["школа купила","парту парты парт",1,80],
        ["пекарь испёк","булку булки булок",1,150],
        ["поезд прошёл","метр метра метров",10,9500],
        ["самолёт доставил","контейнер контейнера контейнеров",10,350],
        ["ученики прочитали","рассказ рассказа рассказов",1,32],
        ["туристы преодолели","километр километра километров",1,80],
        ["магазин получил","посылку посылки посылок",1,160],
        ["команда выиграла","матч матча матчей",1,24],
        ["путешествие заняло","неделю недели недель",1,12],
        ["фотограф сделал","снимок снимка снимков",1,1500]
      ],
      extra: [
        ["на стадионе","зритель зрителя зрителей",500,9999],
        ["на полке","словарь словаря словарей",1,35],
        ["до вершины","метр метра метров",20,4300],
        ["в коллекции","марка марки марок",3,2600],
        ["за рейс доставили","ящик ящика ящиков",1,280],
        ["в кассе","билет билета билетов",2,99],
        ["в порту","корабль корабля кораблей",1,80],
        ["на выставке","картина картины картин",5,250],
        ["в группе","участник участника участников",1,8000],
        ["в парке посадили","сосну сосны сосен",1,90],
        ["мы прошли","шаг шага шагов",50,9999],
        ["в аквариуме","рыбка рыбки рыбок",1,27],
        ["в сети","игрок игрока игроков",1,9000],
        ["в доме","этаж этажа этажей",1,60],
        ["до моря","км",1,1800],
        ["в саду","куст куста кустов",1,55],
        ["за матч","гол гола голов",1,9],
        ["у окна","стул стула стульев",1,4],
        ["вес сыра","кг",1,12],
        ["до села","км",1,70],
        ["кошка съела","рыбку рыбки рыбок",1,3],
        ["вчера купили","книгу книги книг",1,15],
        ["катер прошёл","милю мили миль",1,65],
        ["сумка стоит","рубль рубля рублей",600,9900],
        ["пирог стоит","рубль рубля рублей",150,950],
        ["робот собрал","деталь детали деталей",1,230],
        ["бегун сделал","круг круга кругов",1,25],
        ["редактор проверил","страницу страницы страниц",1,180],
        ["библиотека получила","учебник учебника учебников",1,2500],
        ["мастерская выпустила","велосипед велосипеда велосипедов",1,850],
        ["школьники подготовили","подарок подарка подарков",1,110],
        ["разработчики исправили","ошибку ошибки ошибок",1,120],
        ["художник нарисовал","портрет портрета портретов",1,26],
        ["спортсмен выполнил","упражнение упражнения упражнений",1,24],
        ["покупатель потратил","рубль рубля рублей",20,9999],
        ["коллекционер приобрёл","открытку открытки открыток",1,190]
      ]
    },
    en: {
      basic: [
        ["we bought","apple apples",1,16],
        ["the bus seats","passenger passengers",12,72],
        ["the train has","car cars",3,18],
        ["we have","minute minutes",1,59],
        ["the book has","page pages",20,1200],
        ["the room has","window windows",1,8],
        ["the wait is","hour hours",1,12],
        ["the ticket costs","dollar dollars",1,240],
        ["the class has","student students",5,35],
        ["the race lasts","lap laps",1,75],
        ["the hall holds","person people",50,3500],
        ["the trip took","day days",1,75],
        ["we need","egg eggs",1,12],
        ["we saw","fox foxes",1,4],
        ["we ran","km",1,42],
        ["we own","car cars",1,3],
        ["i got","pen pens",1,12],
        ["we won","cup cups",1,6],
        ["i ate","fig figs",1,5],
        ["i had","dog dogs",1,4],
        ["we sold","hat hats",1,85],
        ["i read","book books",1,35],
        ["buses carry","rider riders",10,85],
        ["lunch costs","euro euros",2,30],
        ["books weigh","pound pounds",2,12],
        ["teams share","coach coaches",2,8],
        ["planes cover","mile miles",30,9500],
        ["students planted","flower flowers",2,150],
        ["visitors purchased","ticket tickets",2,4500],
        ["athletes completed","workout workouts",1,50],
        ["teachers collected","notebook notebooks",1,120],
        ["tourists visited","village villages",1,18],
        ["children collected","sticker stickers",1,400],
        ["workers packed","box boxes",1,300]
      ],
      extra: [
        ["we counted","sheep",1,220],
        ["the bakery sold","loaf loaves",1,145],
        ["we spotted","mouse mice",1,8],
        ["our team scored","goal goals",1,9],
        ["the trail covers","mile miles",1,45],
        ["the tower has","floor floors",5,95],
        ["the museum displays","painting paintings",20,3200],
        ["the hotel has","room rooms",5,1800],
        ["the ferry carries","car cars",10,350],
        ["the concert attracted","fan fans",150,9999],
        ["the recipe needs","lemon lemons",1,5],
        ["the hike took","hour hours",1,14],
        ["we took","step steps",50,9999],
        ["we met","kid kids",1,15],
        ["i saw","cat cats",1,8],
        ["we dug","pit pits",1,9],
        ["i won","bet bets",1,5],
        ["we fed","hen hens",1,20],
        ["we set","trap traps",2,8],
        ["we lit","lamp lamps",1,8],
        ["boats carry","crate crates",2,700],
        ["pilots logged","hour hours",10,9500],
        ["teams scored","point points",2,130],
        ["trains cross","river rivers",2,28],
        ["bakers baked","cake cakes",2,60],
        ["farms supply","store stores",2,500],
        ["drivers saved","minute minutes",1,40],
        ["readers ordered","magazine magazines",1,1200],
        ["students answered","question questions",1,60],
        ["artists painted","portrait portraits",1,35],
        ["engineers designed","building buildings",1,50],
        ["musicians recorded","concert concerts",1,15],
        ["designers created","picture pictures",1,90],
        ["volunteers delivered","package packages",1,900],
        ["passengers carried","suitcase suitcases",1,180],
        ["libraries received","dictionary dictionaries",1,3200]
      ]
    }
  };

  function noun(lang,n,forms) {
    if (forms.length===1) return forms[0];
    if (lang==="en") return forms[n===1 ? 0 : 1];
    const end=n%10;
    if (n%100>=11 && n%100<=14) return forms[2];
    return forms[end===1 ? 0 : end>=2 && end<=4 ? 1 : 2];
  }

  const fits = (s,length) => {
    if (length==="short") return s.length<=4;
    if (length==="medium") return s.length===5 || s.length===6;
    if (length==="long") return s.length>=7;
    return true;
  };

  const cache=new Map();
  function templates(lang,length="all",pack="full") {
    const key=[lang,length,pack].join("/");
    if (cache.has(key)) return cache.get(key);
    const {basic,extra}=bank[lang];
    const result=[];
    for (const [prefix,forms,min,max] of pack==="basic" ? basic : basic.concat(extra)) {
      const lead=prefix.split(" "), units=forms.split(" ");
      if (!lead.every(w=>fits(w,length))) continue;
      if (units.every(w=>fits(w,length))) {
        result.push({lead,units,min,max});
        continue;
      }
      const valid=[];
      for (let n=min;n<=max;n++) {
        if (fits(noun(lang,n,units),length)) valid.push(n);
      }
      if (valid.length) result.push({lead,units,min,max,valid});
    }
    cache.set(key,result);
    return result;
  }

  // Draw without replacement and avoid repeating the same phrase across refills.
  function generator(lang,length,pack) {
    const pool=templates(lang,length,pack);
    let remaining=[],last,previous;
    return ()=>{
      if (!remaining.length) remaining=pool.slice();
      let index=Math.floor(Math.random()*remaining.length);
      if (remaining[index]===last) index=(index+1)%remaining.length;
      const item=remaining.splice(index,1)[0];
      const {lead,units,min,max,valid}=item;
      const size=valid ? valid.length : max-min+1;
      let pick=Math.floor(Math.random()*size);
      if ((valid ? valid[pick] : min+pick)===previous) pick=(pick+1)%size;
      const count=valid ? valid[pick] : min+pick;
      last=item;
      previous=count;
      return [...lead,String(count),noun(lang,count,units)];
    };
  }
  return {templates,noun,generator};
})();
if (typeof module!=="undefined") module.exports=NumberPhrases;
