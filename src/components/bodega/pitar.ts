/**
 * Dos pitidos distintos: uno corto y agudo cuando algo entro, uno largo y
 * grave cuando no.
 *
 * En bodega nadie mira la pantalla mientras carga un camion. El color y el
 * texto siguen ahi para quien pueda mirar, pero el oido es el que trabaja.
 *
 * Vive aparte porque lo usan el escaner de codigo de barras, el etiquetado de
 * tags y el portal RFID, y los tres tienen que sonar igual: un pitido que
 * significa una cosa en una pantalla y otra en la siguiente no sirve de nada.
 */
export function pitar(ok: boolean) {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.connect(vol);
    vol.connect(ctx.destination);
    osc.frequency.value = ok ? 1180 : 320;
    vol.gain.setValueAtTime(0.12, ctx.currentTime);
    vol.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ok ? 0.1 : 0.42));
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.1 : 0.42));
    osc.onended = () => void ctx.close();
  } catch {
    /* sin sonido no pasa nada: el color y el texto siguen ahi */
  }
}
