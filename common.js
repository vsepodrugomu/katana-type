"use strict";

// Original practice lists. Both languages use the same word count and their own length mix.
const CommonWords=(()=>{
  const lists={
    ru:`я в и с а у о к на по за из ты мы он вы не да то но
    же от до ну во со их её уж бы она это как что где там тут мне нас был
    кто так все сам раз они для мой его ещё ему нет год дом два наш сын мир без три
    час вот или при под день друг звук путь свет стол окно стать этот было есть один тоже дело себя
    были мама идти рука пока надо свой меня если даже вода быть поле зима ночь утро море лицо знак брат
    твой могу ведь время город жизнь после можно хочет очень когда много такое слово снова книга ветер школа лучше место
    может тогда чтобы часто делать будет берег рядом видно белый долго потом сердце дверь число земля будто никто любой почти
    перед месяц хотят вместе всегда сейчас каждый первый просто только работа далеко совсем начать страна больше солнце быстро тёплый воздух
    думать писать играть видеть второй минуту хорошо четыре иногда правда человек сегодня говорил который большой сначала сказать сделать ребята кажется
    открыть впервые поэтому конечно русский вернуться говорить смотреть понимать оставить несколько совершенно написать родители количество отвечать посмотреть представлять квартира разговор`.split(/\s+/),
    en:`a i to be in on we it at my if of by or so as go do he us
    one the and you for not are can but see how out may day big now get she all who
    new ago put end run use old boy let man has way time have make work come want good give
    know been like from play take just live mind home last show look seem must next into hand tell best
    each find long same many back part feel down head over help high turn talk need open page room life
    face move keep held more here true idea this that some then with year your both name word easy call
    eyes stop stay book sort well side blue small night right world write sound place first water while start after
    still light never point again about every other great bring there watch order where young learn house story under often
    three until think short close should people before always friend little change around school better listen family almost rather enough
    answer during another between without through picture because thought morning nothing country against looking together children language question two sun`.split(/\s+/)
  };
  // A replayable shuffle lets the server calculate credit from its own prompts.
  function deal(list,seed,count=400) {
    const words=[];
    const random=()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    };
    while(words.length<count) {
      const remaining=list.slice();
      for(let i=remaining.length-1;i>0;i--) {
        const j=Math.floor(random()*(i+1));
        [remaining[i],remaining[j]]=[remaining[j],remaining[i]];
      }
      const avoid=Math.min(6,Math.floor(list.length/2));
      for(let i=0;i<avoid;i++) {
        const j=remaining.findIndex((w,n)=>n>=i && !words.slice(-avoid).includes(w));
        [remaining[i],remaining[j]]=[remaining[j],remaining[i]];
        words.push(remaining[i]);
      }
      words.push(...remaining.slice(avoid));
    }
    return words.slice(0,count);
  }
  return {lists,deal};
})();
if (typeof module!=="undefined") module.exports=CommonWords;
