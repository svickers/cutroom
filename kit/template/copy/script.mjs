// Single source for every word heard in this film. The kit scripts (cutroom/kit/tools) read LINES and
// CHAPTERS; replace these examples with the real script.
//
// LINES: one spoken line each, in order. id is l01, l02, ... (the take files are named after it).
//   text     what is said and captioned
//   say      optional respelling for the TTS when it mispronounces a word (the caption still uses text)
//   caption  optional caption text when it should differ from text
// CHAPTERS: one scene each, in order. id is the scene's host id in index.html and its file
//   compositions/<id>.html; firstLine is the first line spoken in it.
// Optional exports the kit also reads: TITLE and NOTES (storyboard heading), PROMPTS and BEATS
// (storyboard.mjs), STYLE and PRONOUNCE (vo.mjs), CASTING (pick_takes.mjs).

export const TITLE = 'Untitled film';

export const LINES = [
  { id: 'l01', text: 'This is the first line of the film.' },
  { id: 'l02', text: 'And this is the second, which ends it.' },
];

export const CHAPTERS = [
  { id: 'intro', title: 'Intro', firstLine: 'l01' },
];
