'use strict';
const wakeWhenShown = () => { if (!document.hidden) window.sloth.wake(); };
addEventListener('visibilitychange', wakeWhenShown);
wakeWhenShown();
