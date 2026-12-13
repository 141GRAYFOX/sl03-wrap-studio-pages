// The overlay stays in CSS pixels while the renderer changes resolution.
export function createArtworkTransform(stage, {signal, getFrame, begin, change, end, keyboard}) {
 const namespace = 'http://www.w3.org/2000/svg';
 const overlay = document.createElementNS(namespace, 'svg');
 overlay.classList.add('artwork-transform');
 overlay.setAttribute('aria-label', '图片自由变换');
 stage.appendChild(overlay);

 function element(name, attributes) {
  const node = document.createElementNS(namespace, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  overlay.appendChild(node);
  return node;
 }

 const outline = element('polygon', {class: 'transform-outline'});
 const arm = element('line', {class: 'transform-arm'});
 const handles = [0, 1, 2, 3].map(index => element('circle', {
  class: 'transform-corner', r: 9, tabindex: 0, role: 'button',
  'aria-label': ['左上角缩放', '右上角缩放', '右下角缩放', '左下角缩放'][index]
 }));
 const rotation = element('circle', {class: 'transform-rotation', r: 10,
  tabindex: 0, role: 'button', 'aria-label': '拖动旋转图片'});
 let gesture = null;

 function start(event, kind, corner) {
  if (event.button !== 0 || gesture) return;
  const context = begin(event, kind, corner);
  if (!context) return;
  event.preventDefault();
  event.stopPropagation();
  gesture = {pointerId: event.pointerId, context};
  overlay.setPointerCapture(event.pointerId);
 }

 outline.addEventListener('pointerdown', event => start(event, 'move'));
 handles.forEach((handle, index) => {
  handle.addEventListener('pointerdown', event => start(event, 'scale', index));
  handle.addEventListener('keydown', event => keyboard(event, 'scale'));
 });
 rotation.addEventListener('pointerdown', event => start(event, 'rotate'));
 rotation.addEventListener('keydown', event => keyboard(event, 'rotate'));
 overlay.addEventListener('pointermove', event => {
  if (gesture?.pointerId !== event.pointerId) return;
  event.preventDefault();
  change(event, gesture.context);
 });
 function finish(event) {
  if (gesture?.pointerId !== event.pointerId) return;
  const pointerId = gesture.pointerId;
  gesture = null;
  if (overlay.hasPointerCapture(pointerId)) overlay.releasePointerCapture(pointerId);
  end();
 }
 overlay.addEventListener('pointerup', finish);
 overlay.addEventListener('pointercancel', finish);
 overlay.addEventListener('lostpointercapture', finish);
 window.addEventListener('blur', () => {
  if (gesture) finish({pointerId: gesture.pointerId});
 },{signal});

 return {
  update() {
   const frame = getFrame();
   overlay.style.display = frame ? '' : 'none';
   if (!frame) return;
   overlay.setAttribute('viewBox', `0 0 ${stage.clientWidth} ${stage.clientHeight}`);
   outline.setAttribute('points', frame.corners.map(point => `${point.x},${point.y}`).join(' '));
   handles.forEach((handle, index) => {
    handle.setAttribute('cx', frame.corners[index].x);
    handle.setAttribute('cy', frame.corners[index].y);
   });
   const top = {x: (frame.corners[0].x + frame.corners[1].x) / 2,
    y: (frame.corners[0].y + frame.corners[1].y) / 2};
   const center = {x: frame.corners.reduce((sum, point) => sum + point.x, 0) / 4,
    y: frame.corners.reduce((sum, point) => sum + point.y, 0) / 4};
   const length = Math.max(1, Math.hypot(top.x - center.x, top.y - center.y));
   const knob = {x: top.x + (top.x - center.x) / length * 36,
    y: top.y + (top.y - center.y) / length * 36};
   arm.setAttribute('x1', top.x); arm.setAttribute('y1', top.y);
   arm.setAttribute('x2', knob.x); arm.setAttribute('y2', knob.y);
   rotation.setAttribute('cx', knob.x); rotation.setAttribute('cy', knob.y);
  }
 };
}
