// One player per Lava session. Docking, crashes and the retry dialog all
// leave its clock alone. Stream the recording instead of decoding 3 minutes
// of stereo PCM into the game's memory.
function createLavaMusic(button, sound, audio) {
  const title = 'We Will All Go Together When We Go · Tom Lehrer';
  let active = false, enabled = true, player, gain;
  let playing = false, failed = false, attempt = 0;
  try { enabled = localStorage.getItem('jumper.lavaMusic') !== 'off'; } catch {}

  function label() {
    const state = !active ? 'off' : !enabled || !audio.tap() || document.hidden ? 'muted'
      : failed ? 'unavailable' : playing && gain.context.state === 'running' ? 'playing' : 'loading';
    button.hidden = !active;
    button.dataset.state = state;
    button.setAttribute('aria-pressed', String(state === 'playing' || state === 'loading'));
    const action = state === 'unavailable' ? 'Retry music' : state === 'muted' ? 'Enable music' : 'Mute music';
    button.title = action + ' · ' + title;
    button.setAttribute('aria-label', button.title);
  }
  function level() {
    if (active && gain) {
      const audible = enabled && !document.hidden;
      gain.gain.setTargetAtTime(audible ? .48 : 0, gain.context.currentTime, .035);
    }
    label();
  }
  function start() {
    if (!active) return;
    const tap = audio.tap();
    if (!enabled || !tap || document.hidden) return level();
    if (!player) {
      player = new Audio();
      player.loop = true;
      gain = tap.ctx.createGain();
      gain.gain.value = 0;
      tap.ctx.createMediaElementSource(player).connect(gain).connect(tap.master);
      tap.ctx.addEventListener('statechange', label);
      player.onplaying = () => { playing = true; failed = false; label(); };
      player.onwaiting = player.onpause = () => { playing = false; label(); };
      player.onerror = () => { failed = true; playing = false; label(); };
      player.src = 'audio/lava.mp3';
    }
    if (player.paused || failed) {
      const id = ++attempt;
      if (player.error) player.load();
      failed = false;
      player.play().catch(() => {
        if (id === attempt) { failed = true; playing = false; label(); }
      });
    }
    level();
  }
  function setActive(value) {
    if (active === value) return;
    active = value;
    if (active) return start();
    // An exit is final, including when the initial play() is still pending.
    // Silence the graph before the menu or another mode can appear.
    attempt++;
    playing = false;
    if (player) {
      gain.gain.cancelScheduledValues(gain.context.currentTime);
      gain.gain.setValueAtTime(0, gain.context.currentTime);
      player.pause();
      player.currentTime = 0;
    }
    label();
  }
  button.onclick = () => {
    if (!active) return;
    enabled = !enabled || failed || !audio.tap() || gain?.context.state === 'suspended';
    try { localStorage.setItem('jumper.lavaMusic', enabled ? 'on' : 'off'); } catch {}
    if (enabled) {
      audio.unlock();
      if (!audio.tap() && sound.getAttribute('aria-pressed') === 'false') audio.toggle();
    }
    start();
  };
  sound.addEventListener('click', start);
  document.addEventListener('visibilitychange', start);
  label();
  return {setActive};
}
