import type { WebGLRenderer } from 'three';

interface Hooks {
  /** Anropas direkt i klicket: ljud får bara startas då. */
  onClick(): void;
  onStart(session: XRSession): void;
  onEnd(): void;
}

/** Kopplar startknappen. `setReady` anger att banan är laddad. */
export function setupSession(renderer: WebGLRenderer, hooks: Hooks): { setReady(): void } {
  const status = document.querySelector<HTMLParagraphElement>('#status')!;
  const button = document.querySelector<HTMLButtonElement>('#enter')!;
  const xr = navigator.xr;
  let supported = false, ready = false, busy = false;

  const refresh = (): void => {
    button.disabled = busy || !supported || !ready;
    if (!ready) return;
    if (!xr) {
      status.textContent = window.isSecureContext
        ? 'Den här webbläsaren saknar WebXR. Öppna sidan i Quests webbläsare.'
        : 'VR kräver HTTPS. Öppna sidan via en https-adress.';
    } else {
      status.textContent = supported
        ? 'Ta upp kontrollerna, spänn fast handledsremmen och se till att du har gott om plats runt dig.'
        : 'Inget headset hittades. Prova här: dra uppåt över bilden och släpp för att kasta. F byter mellan backhand och forehand, 1–3 byter disc.';
    }
  };

  button.addEventListener('click', async () => {
    if (!xr || busy) return;
    busy = true;
    refresh();
    hooks.onClick();
    let session: XRSession | undefined;
    try {
      session = await xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['layers'] });
      await renderer.xr.setSession(session);
      session.addEventListener('end', () => {
        busy = false;
        refresh();
        hooks.onEnd();
      });
      hooks.onStart(session);
    } catch (error) {
      await session?.end().catch(() => {});
      busy = false;
      refresh();
      status.textContent = `Spelet kunde inte starta: ${error instanceof Error ? error.message : error}`;
    }
  });
  void xr?.isSessionSupported('immersive-vr').catch(() => false).then((yes) => {
    supported = yes;
    refresh();
  });

  return {
    setReady() {
      ready = true;
      refresh();
    },
  };
}
