// The Horror intro: a click-to-enter screen, then a 15-second video recorded from the game (tools/intro-film).
// The video is silent; the song plays beside it so it can keep going under the menu until a level starts.
const END = 15.6;

const CSS = `
#intro { position: fixed; inset: 0; z-index: 50; background: #000; color: #e4e9ff; overflow: hidden; cursor: default;
  font-family: system-ui, sans-serif; transition: opacity .8s; }
#intro.leaving { opacity: 0; }
#intro .intro-enter { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24px;
  background: #03040d; }
#intro .intro-enter p { margin: 0; font-size: 15px; letter-spacing: .3em; text-transform: uppercase; color: #9aa3c7; }
#intro .intro-enter button { font: inherit; font-size: clamp(28px, 6vw, 52px); font-weight: 800; letter-spacing: .06em; color: #ffd696;
  background: transparent; border: 2px solid rgba(228,233,255,.35); border-radius: 999px; padding: 16px 48px; cursor: pointer;
  text-shadow: 0 0 18px rgba(255,214,150,.6); }
#intro .intro-enter button:hover, #intro .intro-enter button:focus-visible { border-color: #ffd696; outline: none; }
#intro video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }
#intro .intro-skip { position: absolute; right: 28px; bottom: 16px; margin: 0; font-size: 13px; letter-spacing: .08em; color: #8a91b0; }
`;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function createIntro({ videoUrl, musicUrl }) {
  const style = el('style');
  style.textContent = CSS;
  document.head.append(style);
  let song = null;

  const stopMusic = () => {
    const playing = song;
    song = null;
    if (!playing) return;
    const fade = setInterval(() => {
      playing.volume = Math.max(0, playing.volume - 0.05);
      if (playing.volume <= 0) { clearInterval(fade); playing.pause(); }
    }, 40);
  };

  // Resolves when the intro is over or skipped.
  const play = ({ volume = 1 } = {}) => new Promise((resolve) => {
    stopMusic();
    const root = el('div');
    root.id = 'intro';
    const enter = el('div', 'intro-enter');
    const button = el('button', '', 'Click to enter');
    button.type = 'button';
    enter.append(el('p', '', 'Headphones on'), button, el('p', '', 'Or press any key'));
    // The video starts loading while the click-to-enter screen shows.
    const video = el('video');
    Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: videoUrl });
    video.setAttribute('aria-hidden', 'true');
    root.append(video, enter);
    document.body.append(root);
    button.focus();

    let started = false, finished = false, timer = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      removeEventListener('keydown', onKey, true);
      root.classList.add('leaving');
      setTimeout(() => { video.pause(); root.remove(); }, 800);
      resolve();
    };
    const begin = () => {
      if (started) return;
      started = true;
      enter.remove();
      root.append(el('p', 'intro-skip', 'Press any key to skip'));
      song = new Audio(musicUrl);
      song.volume = volume;
      song.play().catch(() => {});
      video.play().catch(() => finish());
      // The song is the clock: the video is nudged back in step if it drifts.
      timer = setInterval(() => {
        if (song && !song.paused && Math.abs(video.currentTime - song.currentTime) > 0.12) video.currentTime = song.currentTime;
        if (video.currentTime >= END - 0.05) finish();
      }, 250);
    };
    video.addEventListener('ended', finish);
    video.addEventListener('error', () => { if (started) finish(); });
    // Keys go to the intro only, so the menu behind it never reacts.
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (started) finish(); else begin();
    };
    addEventListener('keydown', onKey, true);
    root.addEventListener('click', () => (started ? finish() : begin()));
  });

  return { play, stopMusic };
}
