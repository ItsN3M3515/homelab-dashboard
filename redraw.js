// Lets any file ask for the page to be drawn again, without knowing who draws it.

let draw = () => {};

export function onRedraw(drawPage) {
  draw = drawPage;
}

export function redraw() {
  draw();
}
