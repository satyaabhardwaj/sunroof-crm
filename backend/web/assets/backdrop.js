// Sign-in backdrop: the photos listed in <body data-photos>, each drifting slowly from a different corner, cross-fading
// every few seconds in a loop. One photo still changes view each round (owner, 10 Dec 2026).
const photos = (document.body.dataset.photos || '').split(',').map((s) => s.trim()).filter(Boolean);
const box = document.createElement('div');
box.className = 'auth-backdrop';
box.setAttribute('aria-hidden', 'true');
document.body.prepend(box);
const paths = [['-3%', '-2%', '3%', '2%'], ['3%', '-2%', '-3%', '2%'], ['-3%', '2%', '3%', '-2%'], ['3%', '2%', '-2%', '-3%']];
const layers = [0, 1].map(() => box.appendChild(document.createElement('i')));
let n = 0;
function show() {
  const layer = layers[n % 2], [fx, fy, tx, ty] = paths[n % paths.length];
  layer.style.backgroundImage = `url("${photos[n % photos.length]}")`;
  Object.assign(layer.style, { '--fx': fx, '--fy': fy, '--tx': tx, '--ty': ty });
  layer.style.setProperty('--fx', fx); layer.style.setProperty('--fy', fy); layer.style.setProperty('--tx', tx); layer.style.setProperty('--ty', ty);
  layer.classList.remove('on'); void layer.offsetWidth; layer.classList.add('on');
  layers[(n + 1) % 2].classList.remove('on');
  n++;
}
if (photos.length) {
  show();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(show, 9000);
}
