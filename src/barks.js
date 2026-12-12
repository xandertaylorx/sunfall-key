// What people shout. Lines pop up over their heads as small speech bubbles.
import { G, camera, THREE, view } from './engine.js';

const LINES = {
  bump: ['Watch it!', 'Hey!', 'Excuse you.', 'Mind your feet!', 'I was standing here.'],
  angry: ['You got a problem?', 'Are you BLIND?', 'Look at my car!', 'Who taught you to drive?', "That's coming out of your pocket!", 'Unbelievable!', 'Say sorry. Say it.'],
  panic: ['RUN!', 'Oh no oh no oh no', "They've got a gun!", 'Somebody help!', 'Get away from me!', 'MOVE!', 'Not today!'],
  gun: ['Is that... a gun?', 'Whoa, whoa.', 'Put that away!', 'Nope. Nope nope.', "I didn't see anything."],
  surrender: ["Don't shoot!", 'Okay! Okay!', 'Take it, just take it!', "I've got kids!", 'Easy... easy...', "Please, I'm on holiday!"],
  plead: ['Please...', "Don't hurt me!", 'Make it stop', 'I want to go home'],
  fight: ['Wrong person, pal.', "Let's GO!", 'Big mistake.', 'You want some?', "I've been waiting for this."],
  dive: ['WHOA!', 'Maniac!', 'Slow DOWN!', 'JEEZ!'],
  help: ['Help...', 'Call a doctor...', "I can't feel my leg", 'Please...'],
  body: ['Oh my god.', 'Are they... dead?', 'Somebody call someone!', "There's a body!"],
  film: ['This is going online.', 'Are you seeing this?', 'Nobody will believe me.', 'World-class vacation footage.'],
  hello: ['Nice hat.', 'Hot one today.', 'Morning.', "How's it going?", 'Try the tacos.', 'You look familiar.', 'Great day for the beach.'],
  thanks: ['Cheers!', 'Pleasure.', 'Keep the change.'],
  freeze: ['FREEZE!', 'On the ground! NOW!', 'Hands where I can see them!', 'Stop right there!', "Don't make me run."],
  lost: ['Where did they go?', 'Spread out!', 'Check that alley.', 'I lost visual.', 'Keep looking.'],
  spotted: ['THERE!', 'I see them!', 'Contact!', 'Got eyes on!', 'Suspect in sight!'],
  shots: ['Shots fired!', 'Taking fire!', 'Cover me!', 'Suspect is armed!', 'Moving up!', 'Flank left!', 'Officer down!'],
  hunch: ['You. Hold it.', 'Something going on here?', 'I am watching you.', 'Put the weapon away.'],
};
const last = {}, pool = [], live = [];
const root = document.createElement('div'); root.id = 'barks'; document.body.insertBefore(root, document.getElementById('bigmap'));
let globalT = -9;
export function bark(p, kind, chance = 0.75) {
  const me = G.player; if (!me || G.state === 'title' || p.inCar || p.inside) return;
  if (Math.abs(p.x - me.x) > 24 || Math.abs(p.z - me.z) > 15 || Math.random() > chance) return;
  if (G.time - (p.barkT || -9) < 2.2 || G.time - globalT < 0.22 || live.length > 5) return;
  const L = LINES[kind]; let i = (Math.random() * L.length) | 0; if (i === last[kind]) i = (i + 1) % L.length; last[kind] = i;
  bubble(p, L[i], p.isCop ? 'cop' : kind === 'panic' || kind === 'surrender' || kind === 'help' ? 'scared' : kind === 'angry' || kind === 'fight' ? 'mad' : '');
}
export function bubble(p, text, cls = '', t = 0) {
  p.barkT = globalT = G.time;
  for (const b of live) if (b.p === p) b.t = 0;
  const el = pool.pop() || document.createElement('div'); el.className = 'bark ' + cls; el.textContent = text; root.appendChild(el);
  live.push({ el, p, t: t || 1.3 + text.length * 0.045 });
}
const v = new THREE.Vector3();
export function toScreen(x, y, z, out) {
  v.set(x, y, z).project(camera);
  const w = view.lowW * view.css, h = view.lowH * view.css;
  out.x = ((v.x + 1) / 2) * w - view.css; out.y = ((1 - v.y) / 2) * h - view.css; return out;
}
const q = {};
export function updateBarks(dt) {
  for (let i = live.length - 1; i >= 0; i--) {
    const b = live[i]; b.t -= dt;
    if (b.t <= 0 || b.p.inside || (b.p.dead && b.t > 0.4 && (b.t = 0.4) < 0)) { b.el.remove(); pool.push(b.el); live.splice(i, 1); continue; }
    toScreen(b.p.x, (b.p.y || 0) + 3.1, b.p.z, q);
    b.el.style.transform = `translate(-50%,-100%) translate(${Math.round(q.x)}px,${Math.round(q.y)}px)`; b.el.style.opacity = Math.min(1, b.t * 5);
  }
}
