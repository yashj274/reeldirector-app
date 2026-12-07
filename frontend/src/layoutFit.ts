/** The largest `aspect` (width / height) box that fits inside `width` × `height`, centred. */
export function fitAspect(width: number, height: number, aspect: number) {
  if (!(width > 0) || !(height > 0) || !(aspect > 0)) return { width: 0, height: 0, left: 0, top: 0 };
  const fitWidth = Math.min(width, height * aspect);
  const fitHeight = fitWidth / aspect;
  return { width: fitWidth, height: fitHeight, left: (width - fitWidth) / 2, top: (height - fitHeight) / 2 };
}
