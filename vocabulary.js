"use strict";

const vocabulary = {
  ru: `
    катана ветер тень луна клинок сакура путь воин огонь гора река свет ночь
    туман звезда меч тихий рассвет небо снег волна цветок камень сила дождь след затмение
    молния храм осень полёт вода лист трава ручей запад лес шум дорога поле
    слово удар время мастер битва бамбук дом закат берег поток песок город замок
    мост ветка крона облако день море остров солнце круг стрела скорость чай знак
    кисть тушь друг птица звук ритм дзен покой весна свиток сад искра алый
    лезвие гроза холм склон сталь башня мечта струна дым маска звёзды север голос
    земля дождик ливень плащ тишина зима смелый быстрый роса россыпь заря гром эхо
    лотос рыба ветерок перо ива сосна даль сумрак маяк крыша песня шаг расцвет
    душа сердце мир пламя воздух золото линия работа мысль узор синий камыш дождевой
    лесной первый один семь три тайна стих ключ дверь можно рано сюда место
    быть стоять новый как там найти легко выше ждать сразу мало долго снова
    близко читать яркий знать видеть тонкий честь вера хвоя огни вопрос ответ память
    свобода боевой дерево быстро менять точно лететь плыть делать идти рука писать резать
    иногда пока смотреть рядом вдаль всегда удача защита выбор пустота сумка нитка вишня
    тропа озеро волк лиса дракон окно отряд шёлк погода тепло утро холод мимо
    скала дальше капля сова светлый жаба трость флаг трон низко чистый рис тихо
    бумага ручка верный вместе сон звон белый тёмный прямо ладонь корабль чайка искать
    правда луч ножны самурай музыка шаги живой сейчас зеркало враг чёрный юг начало
    конец игра опыт навык абрикос автобус билет вагон велосипед городок домик поезд пешком
    улица площадь переулок проспект фонтан скамейка остановка вокзал трамвай метро такси машина руль
    колесо мотор бензин шоссе мостовая асфальт развилка тупик поворот квартал проезд тротуар двор
    парк аптека банк магазин школа почта рынок музей завод фабрика стадион театр кино
    библиотека выставка мастерская киоск ларёк витрина касса очередь скидка покупка продажа товар цена
    команда группа толпа гость сосед соседка встреча адрес номер картина тетрадь открытка письмо
    посылка пакет коробка свёрток кольцо брелок телефон фонарь лампа свеча светильник гирлянда пустырь
    тоннель переезд гараж порт аэропорт самолёт рейс поездка багаж отпуск карта граница маршрут
    страна столица область восток район окраина центр посёлок деревня ферма дача огород хутор
    тропинка поляна курган луг овраг болото пруд долина вершина хребет ледник вулкан пустыня
    равнина океан залив течение водопад пена прибой прилив отлив шторм риф коралл русло
    исток устье бухта глубина плот лодка парус якорь мачта палуба весло судно борт
    флот гавань причал волны лёд иней град метель буря мороз жара духота прохлада
    тишь радуга зной градус вихрь снежинка сугроб капель апрель январь февраль март май
    июнь июль август сентябрь октябрь ноябрь декабрь неделя будни выходной вторник среда четверг
    пятница суббота полдень вечер полночь сумерки полоса минута секунда час месяц год век
    эпоха сезон период миг середина финал вчера сегодня завтра скоро аллея ствол корень
    плод семя зерно ветвь мох дуб берёза клён ель кедр липа пальма тополь
    орех шишка роща пень осина куст сирень бутон роза пион лилия ромашка тюльпан
    василёк мак лепесток стебель клумба почва глина песчинка гриб ягода малина клубника черника
    смородина слива груша яблоко арбуз дыня персик лимон апельсин банан мандарин виноград ананас
    киви хурма финик изюм варенье капуста морковь картошка перец лук огурец помидор тыква
    салат редис горох укроп зелень фасоль чеснок свёкла овощ фрукт хлеб мука кофе
    молоко сливки масло сахар соль мёд сыр йогурт творог тесто суп каша мясо
    курица яйцо лапша соус сок напиток завтрак обед ужин вкус запах аромат ложка
    вилка нож тарелка чайник чайная чашка стакан бутылка кувшин кастрюля крышка банка поднос
    печенье булка пирог торт пирожок конфета шоколад десерт начинка кусок пачка порция кухня
    повар кошка кот собака пёс котёнок щенок мышь лошадь конь коза овца баран
    корова бык кролик утка гусь петух заяц барсук лось кабан бобр белка барс
    рысь ёж олень медведь леопард лев тигр слон жираф зебра верблюд орёл сокол
    ястреб ворона сорока воробей лебедь голубь соловей дятел журавль попугай пингвин павлин кит
    дельфин акула осьминог краб рак щука окунь форель змея черепаха ящерица пчела муха
    комар муравей бабочка жук стрекоза паук улитка крыло клюв хвост лапа коготь шерсть
    чешуя гнездо логово стая семья брат сестра отец мама папа мать бабушка дедушка
    дочь сын дядя тётя родители дети ребёнок малыш человек люди девушка парень мужчина
    женщина подруга товарищ приятель напарник пара коллега знакомый ученик учитель класс урок пример
    задача решение учебник доска мел карандаш линейка краска ластик дневник страница обложка листок
    буква слог строка точка запятая абзац текст глава рассказ роман сказка повесть сюжет
    автор писатель герой легенда миф история поэт рифма басня загадка шутка совет идея
    смысл тема спор разговор беседа молчание фраза речь язык имя фамилия новость заметка
    ошибка правило пробел перевод словарь черновик знание умение оценка зачёт экзамен диплом студент
    наука исследование физика химия математика культура искусство спорт отдых счастье радость улыбка грусть
    смех слеза надежда любовь дружба нежность доверие забота доброта тревога страх смелость ложь
    совесть стыд гордость обида гнев восторг чувство удивление интерес внимание терпение решимость талант
    успех победа ничья награда приз медаль рекорд попытка тренировка матч бег прыжок мяч
    гол ворота сетка каток коньки лыжи корт клуб победитель игрок тренер соперник турнир
    счёт шахматы фигура шах король ферзь ладья пешка мат ход партия жребий кубик
    колода фишка голова лицо волосы глаз бровь ресницы нос щека рот зуб ухо
    шея плечо спина локоть палец живот колено нога стопа тело кожа кровь кость
    дыхание пульс здоровье врач боль кашель пальто куртка шапка рубашка свитер шарф перчатки
    рукав карман ремень рюкзак обувь сапог носок платье юбка брюки джинсы футболка ткань
    хлопок нить игла шов узел пуговица зонт очки часы здание этаж подъезд лестница
    лифт коридор зал комната ванная спальня балкон потолок пол стена обои стекло порог
    крыльцо труба чердак подвал печь камин кирпич бетон забор калитка стол стул шкаф
    полка кровать диван кресло ковёр штора подушка одеяло бельё полотенце мыло щётка ящик
    полотно корзина ведро ведёрко губка веник мусор пыль порядок ремонт инструмент молоток гвоздь
    пила винт гайка деталь верёвка лопата верстак размер длина ширина высота вес железо
    медь серебро металл бронза уголь нефть газ гранит мрамор алмаз рубин жемчуг янтарь
    кварц атом частица энергия ток заряд батарея магнит сигнал провод схема датчик двигатель
    робот космос планета спутник ракета орбита комета галактика телескоп созвездие туманность цифра число
    ноль два четыре пять шесть восемь девять десять сто тысяча миллион сумма плюс
    минус квадрат угол треугольник грань ось радиус объём диаграмма график формула компьютер экран
    клавиша курсор файл папка данные пароль поиск запрос сайт сеть сервер программа код
    шрифт набор символ модель кнопка меню помощь версия обновление запуск проект план цель
    срок этап проверка режим канал связь доступ копия запись видео фото кадр камера
    снимок фильм серия сцена актёр роль зритель мелодия нота аккорд скрипка гитара клавиши
    барабан флейта оркестр хор концерт портрет рисунок форма цвет оттенок рамка холст танец
    праздник подарок цветы дата дело случай причина итог труд бизнес офис фирма отдел
    директор клиент заказ сделка деньги монета кошелёк прибыль бюджет долг право закон суд
    народ власть жизнь служба почёт свой весь любой каждый такой другой иной этот
    тот сам самый кое кто никто что ничто всё она они оно нас
    вам вас наш ваш мой его её твой себя себе ему меня мне
    тебя тебе где куда откуда когда зачем почему какой сколько который потому если
    даже пусть чтобы ведь либо или тоже только здесь тогда теперь часто редко
    никогда опять очень почти ещё уже много больше меньше недавно потом сначала позже
    обычно вдруг далеко обратно около внутри снаружи вверх вниз справа слева впереди позади
    вокруг вдоль через перед после между среди кроме без для хорошо плохо важно
    нужно нельзя трудно просто особенно громко спокойно весело поздно медленно аккуратно вовремя резко
    давно верно наконец красиво второй третий старый юный молодой взрослый высокий низкий длинный
    короткий широкий узкий большой малый огромный мелкий крупный толстый добрый злой сильный слабый
    громкий звонкий лёгкий тяжёлый красный оранжевый жёлтый зелёный голубой серый розовый золотой лиловый
    свежий грязный мокрый сухой мягкий твёрдый гладкий круглый острый тупой ровный горячий холодный
    тёплый скорый близкий дальний главный важный нужный особый простой сложный полный пустой общий
    редкий лучший худший красивый приятный ловкий умный смешной родной честный храбрый весёлый грустный
    сладкий кислый горький солёный вкусный ясный зимний летний думать брать отдать взять дать
    сказать спросить петь учить понять слышать бежать нести сидеть спать есть пить строить
    играть узнать сделать помнить жить рисовать любить помочь ехать ходить летать хотеть мочь
    стать работать считать выбрать вернуть оставить открыть закрыть начать закончить решить дружить мечтать
    встречать уйти прийти выйти спешить молчать кричать смеяться радовать дышать верить слушать улыбаться
    готовить купить платить продать носить мыть чистить чинить просить отвечать забыть держать отдыхать
    ломать бросить поймать падать вставать поднять сесть расти терять хранить собрать отправить вести
    ставить создать править везти катить прыгать гулять танцевать учиться медлить вернуться бить гнать
    защищать ковать точить беречь спасти победить догнать заметить мечник стрелок охотник путник рыцарь
    маг страж принц тролль гном эльф великан ведьма волшебник корона дворец крепость сокровище
    сундук клад поход дружина слава щит броня шлем копьё топор сабля кинжал посох
    печать руна талисман зелье тайник чудо магия видение судьба пещера подземелье факел костёр
    лагерь палатка скалы дух
    я ты он мы вы ей им нам моя мои наши своё сама всех
    тут вот нет да надо было будет был была были чтоб иду идём ходим
    еду едет сплю вижу видел слышу знаю знает верю люблю хочу хочет могу можем
    взял дали жду шёл шли дома всем две раз разы оба готов утром ночью
    зимой летом весной осенью раньше ближе туда легче лучше пора рисую читаю пишу бегу
    бежит плывёт ест пьёт смотрю ищу ищет беру даю несу везу зову помню играю
    жила едут придёт приди дай иди бери держи стой сядь скажи пиши открой закрой
    читай беги несёт сидит летит светит горит поёт любят сны песни игры дни руки
    ноги глаза губы уши плечи друзья семьи гости дочка сыночек тётка дед бабуля внучка
    ребята котик коты мышка зайка гуси ёжик пони рыбы птицы куры совы усы пельмени
    сырок соки плита кружка супы сало яблоки груши пончик овощи фрукты орехи кабачок яйца
    блины марка маркер буквы цифры столы окна двери ключи нитки стёкла кран зубы шкафы
    углы садик улицы дворы поля леса горы листья кусты ветки реки ручьи лучи тучи
    лужа льёт жарко белая милый новая первое светло мокро клик чат лайк пост блог
    наушники уроки список числа слова книги тетради билеты станция вещи рубли покупки авто велик
    футбол сбор танцы привет спасибо давай ладно вполне минуту часа часов лет назад вперёд
    холодно
  `.trim().split(/\s+/),
  en: `
    katana wind shadow moon blade cherry path warrior fire mountain river light night
    mist star sword quiet dawn sky snow wave flower stone power rain trace
    storm shrine autumn flight water leaf grass stream west forest road field word
    strike time master battle bamboo house dusk shore flow sand city castle bridge
    branch cloud day sea island sun circle arrow speed tea sign brush ink
    friend bird sound rhythm calm peace spring scroll garden spark red edge hill
    steel tower dream current string smoke mask north voice earth cloak silence winter
    brave fast dew thunder echo lotus fish breeze feather pine far beacon roof
    song step soul heart world flame air gold shape work thought pattern blue
    first one seven three secret verse key door early place stand new how
    there find easy high wait now small long again close read bright know
    see honor faith lights question answer memory free tree quick change fly swim
    walk hand write cut when look always luck guard choice bag trail lake
    wolf fox dragon window silk warm cold rock drop owl flag clean rice
    paper pen true together sleep ring white dark right ship mirror foe start
    end game skill glade run left trust green black purple fall old ancient
    beside real next before call name take perfect more map part wild learn
    slow sharp rise clear hope home ball teach draw bear iron pass hide
    shine alone whistle turn watch spin over near glide climb land rest open
    rush spirit ability able about above across action act active add address advice
    after age ago all almost along already also among amount animal another any
    anyone anything appear apple area arm around arrive art ask away baby back
    bad bank base beach beat beautiful begin behind believe below best better between
    big boat body book both boy bring brother build bus business busy buy
    camera can car care carry case cause check child children choose class color
    come common complete could country course decide deep develop different do does down
    drive during each eat enough even ever every example eye face fact family
    father feel few finish five floor follow food foot for form four from
    front full get girl give go good great grow group happen happy hard
    have head hear help here hold idea important inside into just keep kind
    large last late leave less letter life like line list little live love
    low make man many may mean might minute money month morning most mother
    move much music must need never nothing number often once only other our
    out own page people person plan play point problem program put quite ready
    really reason remember room same say school second seem send set show side
    some something sometimes soon south speak special state stay still stop story street
    strong study such sure talk team tell than that their them then these
    thing think this those through today too town try two under until use
    very want way week well what where which while who whole why will
    with without woman would year young your against ahead summer monday tuesday wednesday
    thursday friday saturday sunday weekend holiday january february march april june july august
    september october november december calendar clock century period season moment yesterday tomorrow midnight
    noon sunrise sunset evening future past hour decade era date forever later suddenly
    quickly slowly exactly finally probably possibly directly simply usually rather quietly loudly carefully
    recently avenue corner square highway lane tunnel crossing traffic route direction travel journey
    ticket driver station train tram plane airport taxi wheel seat truck engine fuel
    bicycle bike scooter wagon fountain statue bench park shop market store supermarket bakery
    factory office hotel cash card sale price cost offer cheap gift coin wallet
    luggage purse payment order service client manager worker job company brand meeting project
    task goal target lesson student teacher desk pencil ruler rubber notebook chalk grade
    mark subject library science math physics language english history geography biology chemistry exam
    test college university doctor nurse patient medicine health pain exercise breath smile laugh
    brain eyebrow cheek ear hair mouth nose neck tooth lip shoulder chest stomach
    leg elbow knee finger toe ankle bone skin muscle blood mind feeling worry
    fear joy kindness sadness anger courage surprise trouble wish desire doubt truth lie
    honest pride patience fun joke chance effort result success loss parent sister uncle
    aunt cousin grandpa grandma son daughter neighbor husband wife visitor guest partner stranger
    couple crowd apartment ceiling wall stairs gate porch fence lock brick garage basement
    balcony kitchen yard living bathroom bedroom hall bed blanket pillow sheet table chair
    carpet sofa lamp candle shelf drawer box tools ladder bucket towel glass plate
    fork knife spoon cup bowl pot pan bottle jar fridge oven stove bin
    sink soap shower lunch dinner breakfast meal drink coffee juice milk cream butter
    sugar honey salt pepper ice egg cheese bread toast soup salad meat chicken
    cake dough cookie pie pizza pasta flour sweet menu taste smell flavor snack
    fruit vegetable potato onion garlic carrot bean corn tomato grain nut orange lemon
    berry grape peach pear plum melon banana mango coconut olive mushroom seed salmon
    tuna crab shell whale dolphin shark seal octopus frog turtle snake spider dragonfly
    ant bee butterfly duck goose eagle dove crow hawk swan sparrow nest wing
    pet cat dog rabbit horse cow goat sheep hen mouse deer lion tiger
    leopard zebra bat monkey squirrel hedgehog panda elephant camel giraffe zoo jungle bark
    root oak willow maple bush pond ocean valley desert cliff canyon volcano cave
    coast harbor port sailor sail anchor board tide foam fog frost lightning weather
    climate flood dust sunshine rainbow yellow pink brown gray silver bronze copper metal
    wood plastic cotton leather fabric wool clothes shoe sock hat cap boot coat
    jeans shirt skirt dress pocket belt scarf glove suit fashion jacket button thread
    needle umbrella hot cool dirty empty wide narrow smooth rough flat soft simple
    heavy thin thick tall short fresh rich poor difficult weak modern loud safe
    dangerous polite angry lonely serious careful lazy closed pretty lovely ugly famous clever
    funny smart strange normal rare tired tiny giant huge solid correct wrong fine
    natural local gentle exciting false useful friendly lucky public private final popular powerful
    main personal equal basic top bottom middle center outside round east surface length
    height width depth weight distance size angle curve triangle block cube symbol zero
    six eight nine ten eleven twelve twenty thirty hundred thousand million half quarter
    double total sum value level degree pair cover title author writer chapter reading
    poem poet novel tale legend news article message speech text reply sentence note
    record meaning rhyme concert band stage dance dancer movie theater scene actor character
    artist picture photo image paint shade design frame video screen guitar piano drum
    violin tune track melody radio channel film cartoon comic microphone studio keyboard press
    file folder font phone mobile tablet charge battery cable signal computer software code
    data network internet website digital search link click browser account mail inbox login
    password update download server system device version error command input output control object
    type space event loop function method save select tool model process switch support
    machine motor energy oil electric wire magnet robot atom planet rocket satellite universe
    solar orbit telescope comet galaxy sport tennis soccer race match court pool player
    score winner runner running ski skating skate jump coach prize medal victory chess
    king queen pawn knight piece win fight magic spell wizard shield bow hero
    quest adventure enemy monster ghost kingdom crown throne prince princess army soldier danger
    attack defense captain camp treasure armor dagger rope torch crystal potion mystery beast
    accept achieve admit agree allow apply argue avoid bake balance become belong bend
    bet bite blow borrow break breathe burn catch chase collect compare cook copy
    count create cross cry deliver describe destroy discover divide earn enjoy enter escape
    explain fail fill fix forget forgive guess guide hate hit hurry imagine improve
    include invite join kick kiss lend let lift listen lose meet miss mix
    notice pay pick practice prefer prepare promise protect prove pull push raise reach
    receive repeat return ride sell serve shake share shoot sing sit solve spend
    steal throw touch understand visit wake wash wear focus violet amber silent distant
    rapid sudden hidden endless steady broken frozen proud combo motion meteor weapon timer
    training challenge crane raven samurai temple abstract access activity adult afraid alarm album
    alert alive appeal arrival attention audience average award background beauty beginning border boss
    career church club community condition contact culture customer damage death decision detail difference
    economy education effect experience force growth hospital human industry information interest issue law
    matter member nature newspaper opportunity party police product region report research role rule
    situation society source technology television term theory trade unit view war youth workshop
    badge plain pack shelter compass mud tent summit coral reef horizon diving snowflake
    raincoat helmet opening village plaza cafe festival lantern applause subway passenger insect strength
    sprint movement format cursor saved option user shift typing volume display setting scale
    editor binary academy accident addition advantage afternoon agency agent airline aspect basket bath
    beer bell birth birthday bit building deal football god kid plant trip
    i me my we us you he she him her its they ours mine
    it no yes so whose did done has had be am is are were
    was been shall should since up by as of on an to if yet
    twice comes came goes went going got gets gave gives lets walks walked runs
    ran riding rides takes took taken says said speaks spoke likes liked loves loved
    lives lived sees saw seen knows knew makes made making writes wrote reads heard
    told looks looked wants wanted feels felt moves moved finds found sent brings tries
    tried uses used keeps kept calls called picks picked sits sat waits stood held
    holds helps helped opens plays played playing sleeps starts stops works worked working talks
    smiles eats ate cooked sings sang drinks draws asked thinks learns learned jumps swing
    bought buys needs needed baked turns nice dear cute fair third dry sad days
    nights times years months hours weeks friends kids girls boys names moms dads families
    games parks shops stores rooms places beds birds dogs cats horses frogs pets ducks
    bears cows ants bees bugs eyes noses ears feet arms hands heads legs fingers
    teeth shoes hats shirts socks pants coats cups bowls plates cakes apples nuts pears
    grapes peas eggs beans fries chips candy pies ham mugs forks pots cars buses
    bikes roads trains trips ships boats planes wheels keys maps phones bags toys balls
    tables walls chairs trees clouds flowers leaves fields hills stars colors suns seas beaches
    waves skies lakes rivers stones plants seeds gardens woods farms houses doors windows floors
    pages words books songs sounds ideas lines lists notes pens numbers letters lessons classes
    schools movies cards points teams rules goals hello hey thanks thank please okay welcome
    hi bye mom dad online post blog email files chat clip tonight
  `.trim().split(/\s+/),
};
if (typeof module !== "undefined") module.exports = vocabulary;
