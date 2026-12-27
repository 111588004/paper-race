// Stakes for common gatherings. The theme is read from the stake text, so a text typed by hand gets its animation too.
// Texts: now = who it would be at this moment, late = joined halfway, you/safe/other = on the phones.
export const STAKES = [
  { key: 'dishes', when: '露營', stake: '最後一名明天早餐洗碗', test: /碗|盤子|碟|杯子/, now: '目前輪到洗碗', late: '免洗碗', nobody: '這次沒有人要洗碗',
    thanks: ['洗碗的人最大，早餐可以第一個選。', '車開得很拼，碗交給你最放心。', '泡泡歸你，掌聲也歸你。'], you: '這次是你，辛苦了。早餐你先選。', safe: '不用洗碗', other: '會洗，記得說謝謝' },
  { key: 'gift', win: true, when: '交換禮物', stake: '第一名先選禮物', test: /禮物/, now: '目前可以先選', late: '不算賭注', nobody: '這次禮物用抽的',
    thanks: ['慢慢挑，大家都在看你的表情。', '最大的那盒，通常是衛生紙。', '拆到什麼都要說好喜歡。'], you: '禮物你先選，慢慢挑。', safe: '等一下換你選', other: '先選禮物' },
  { key: 'song', when: '跨年唱歌', stake: '最後一名先唱一首', test: /唱|歌|KTV|表演|跳舞/i, now: '目前輪到上台', late: '免上台', nobody: '這次沒有人要上台',
    thanks: ['麥克風給你，歌大家幫你點。', '唱到副歌之前，不准切歌。', '走音沒關係，有感情就好。'], you: '這次是你，先清一下喉嚨。', safe: '不用上台', other: '要唱了，手機準備錄影' },
  { key: 'bill', when: '火鍋尾牙', stake: '最後一名今天買單', test: /買單|請客|付錢|結帳|埋單/, now: '目前輪到買單', late: '免買單', nobody: '這次各付各的',
    thanks: ['謝謝老闆，下次還跟你出來。', '現在加點肉，應該來得及。', '發票給你，說不定會中。'], you: '這次是你，謝謝老闆。', safe: '不用買單', other: '買單，記得說謝謝老闆' },
  { key: 'trash', when: '過年大掃除', stake: '最後一名去倒垃圾', test: /垃圾|回收|打掃|掃地|大掃除|廁所/, now: '目前輪到倒垃圾', late: '免倒垃圾', nobody: '這次垃圾先放著',
    thanks: ['聽到音樂了嗎？快點，車要走了。', '廚餘也麻煩你，袋子在門口。', '跑起來，剛剛開車也沒這麼慢。'], you: '這次是你，聽到音樂就要衝。', safe: '不用倒垃圾', other: '去倒，還有誰要順便丟' },
  { key: 'king', win: true, when: '過年圍爐', stake: '第一名今天不用做家事', test: /./, now: '目前坐在王座上', late: '不算賭注', nobody: '這次王座是空的',
    thanks: ['請坐，水果馬上切好。', '遙控器和沙發都是你的。', '有事吩咐，今天有效。'], you: '王座是你的，今天有效。', safe: '下次換你坐', other: '是今天的國王' },
  { key: 'drive', when: '開車出遊', stake: '最後一名明天當司機', test: /司機|開車|載/, now: '目前輪到開車', late: '免開車', nobody: '這次搭車去',
    thanks: ['大家說會陪你聊天，然後就睡著了。', '歌單你選，反正沒有人醒著。', '剛剛開成這樣，明天請慢慢開。'], you: '這次是你，今天早點睡。', safe: '明天可以睡', other: '開車，上車就睡吧' },
  { key: 'drink', when: '朋友家', stake: '最後一名請大家喝飲料', test: /飲料|奶茶|手搖|珍珠|咖啡/, now: '目前輪到請喝飲料', late: '免請客', nobody: '這次喝白開水',
    thanks: ['半糖少冰，六杯，謝謝。', '珍珠記得加，吸管要粗的。', '外送也可以，心意有到就好。'], you: '這次是你，先問大家喝什麼。', safe: '有飲料喝', other: '請喝飲料，快想要喝什麼' },
];
const isWin = (stake) => /^(第一名|冠軍|贏)/.test(stake);
// -> one of STAKES, or null for a stake without a theme. A prize for the winner never gets a loser's animation, and the other way round.
export function themeOf(stake) {
  const t = String(stake ?? '').trim(), win = isWin(t);
  return (t && STAKES.find((x) => !!x.win === win && x.test.test(t))) || null;
}
// The line of the standings the stake is about: the winner for a prize, else the last place. null when nobody is in the bet.
export function targetOf(champ) {
  const rows = Array.isArray(champ?.standings) ? champ.standings : [], last = rows.find((r) => r.pid === champ?.dishes) || null;
  return last && isWin(String(champ.stake ?? '').trim()) ? rows.find((r) => !r.late) || null : last;
}
