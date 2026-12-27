// Which layout a phone gets. Pure, so that test/pad.test.js can check it.
/** Only the remote itself turns: in the lobby or shop a turned layout would push buttons off an upright screen. */
export function fitPad(w, h, screen, wantsTurn) {
  const portrait = h > w, turned = portrait && !!wantsTurn && ['drive', 'practice'].includes(screen);
  const wide = !portrait || turned;
  return { portrait, turned, wide, short: wide && Math.min(w, h) < 380 }; // browser bars eat the height of a landscape phone
}
